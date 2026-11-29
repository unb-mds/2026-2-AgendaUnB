"""Adaptador público: destino fixo, sem sessão de usuário e sem redirecionamento."""
import time
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import re
import httpx

BASE_URL = "https://followw.app/api"
MAX_ATTEMPTS = 3
TRANSIENT_HTTP_STATUSES = {429, 500, 502, 503, 504}
PATHS = frozenset({"/public/classrooms/units", "/public/classrooms", "/public/subjects"})


class CatalogError(Exception):
    def __init__(self, code, *, path=None, status=None):
        super().__init__(code)
        self.path = path
        self.status = status


def _retry_delay(response, attempt: int) -> float:
    retry = response.headers.get("Retry-After", str(2 ** attempt))
    try:
        delay = float(retry)
    except ValueError:
        try:
            delay = (parsedate_to_datetime(retry) - datetime.now(timezone.utc)).total_seconds()
        except (ValueError, TypeError):
            raise CatalogError("retry_after_invalido") from None
    if not 0 <= delay <= 60:
        raise CatalogError("limite_da_origem")
    return delay


def _validate_request(path, params):
    if path not in PATHS:
        raise CatalogError("endpoint_proibido")
    if path != "/public/classrooms/units":
        if not (params.get("unit") or params.get("code")) or not re.fullmatch(r"20\d{2}\.[12]", str(params.get("semester", ""))):
            raise CatalogError("filtros_invalidos")
    if set(params) - {"unit", "code", "semester"}:
        raise CatalogError("filtros_invalidos")


class FollowwClient:
    def __init__(self, *, transport=None, sleep=time.sleep, clock=time.monotonic):
        self.transport, self.sleep, self.clock = transport, sleep, clock
        self.last_request = None

    def _throttle(self) -> None:
        if self.last_request is not None:
            self.sleep(max(0, 1 - (self.clock() - self.last_request)))
        self.last_request = self.clock()

    @staticmethod
    def _parse_list_response(response: httpx.Response) -> list[dict]:
        try:
            data = response.json()
        except ValueError:
            raise CatalogError("resposta_invalida") from None
        if not isinstance(data, list) or any(not isinstance(item, dict) for item in data):
            raise CatalogError("resposta_invalida")
        return data

    def get(self, path, **params):
        _validate_request(path, params)
        for attempt in range(MAX_ATTEMPTS):
            can_retry = attempt + 1 < MAX_ATTEMPTS
            self._throttle()
            try:
                # Um cliente por chamada impede reaproveitar Set-Cookie da origem.
                with httpx.Client(timeout=httpx.Timeout(20, read=30), follow_redirects=False, trust_env=False, transport=self.transport) as client:
                    response = client.get(BASE_URL + path, params=params)
            except httpx.TransportError:
                if can_retry:
                    self.sleep(2 ** attempt)
                    continue
                raise CatalogError("origem_indisponivel", path=path) from None
            if can_retry and response.status_code in TRANSIENT_HTTP_STATUSES:
                self.sleep(_retry_delay(response, attempt))
                continue
            if response.status_code != 200:
                raise CatalogError("resposta_http_invalida", path=path, status=response.status_code)
            return self._parse_list_response(response)


def _normalize_row(row, subjects, unit, period):
    subject = row.get("subject") or {}
    code, number = subject.get("code"), row.get("number")
    if not isinstance(code, str) or not code.strip() or not isinstance(number, str) or not number.strip() or row.get("semester") != period or not subject.get("name"):
        return None, {"code": "identidade_incompleta", "unit": unit["id"], "period": period}
    code, number = code.strip().upper(), number.strip()
    matches = [c for s in subjects if s.get("code") == code and (s.get("unit") or {}).get("id") == unit["id"]
               for c in s.get("classrooms", []) if c.get("number") == number and c.get("semester") == period]
    ids = {str(c["sigaa_id"]) for c in matches if c.get("sigaa_id") is not None}
    if len(ids) > 1:
        return None, {"code": "identidade_conflitante", "subject_code": code, "unit": unit["id"], "period": period, "number": number}
    return {
        "origem": "followw", "codigo": code, "nome": subject["name"],
        "disciplina_origem_id": str(subject["sigaa_id"]) if subject.get("sigaa_id") is not None else None,
        "oferta_origem_id": next(iter(ids)) if len(matches) == 1 and ids else None,
        "unidade": str(unit["id"]), "nivel": None, "turma": number,
        "ano": int(period[:4]), "semestre": int(period[-1]),
        "professor": ", ".join(row.get("professors") or []) or None, "horarios": row.get("schedule"),
    }, None


def normalize(live, subjects, unit, period):
    """Presença vem da busca ao vivo; só correspondências exatas enriquecem o ID."""
    result, rejected = [], []
    for row in live:
        offer, issue = _normalize_row(row, subjects, unit, period)
        if issue is not None:
            rejected.append(issue)
        else:
            result.append(offer)
    unique, conflicts = {}, set()
    for offer in result:
        key = (offer["codigo"], offer["unidade"], offer["turma"], offer["ano"], offer["semestre"])
        if key in unique and unique[key] != offer:
            conflicts.add(key)
        unique[key] = offer
    for key in conflicts:
        rejected.append({"code": "identidade_conflitante", "subject_code": key[0], "unit": unit["id"], "period": period})
    return [offer for key, offer in unique.items() if key not in conflicts], rejected
