"""Texto e sugestões não confiáveis: validar procedência antes de persistir."""
import io
import re
import unicodedata
from dataclasses import dataclass
from datetime import date, time
from html import unescape
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from pypdf import PdfReader

from src.modules.syllabus.class_schedule import class_starts_from_schedule, class_starts_in_plan
from src.modules.syllabus.processing_config import ProcessingConfig, ProcessingError

VERSION = "syllabus-v9-dated-exam-rows"
_MAX_TITLE_LENGTH = 300
_MAX_CANDIDATES = 100
Kind = Literal["prova", "trabalho"]
AmbiguousField = Literal["titulo", "tipo", "data", "hora"]


@dataclass(frozen=True)
class TextPage:
    pagina: int | None
    texto: str


class CandidateData(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    titulo: str = Field(min_length=1, max_length=_MAX_TITLE_LENGTH)
    tipo: Kind
    data_sugerida: date | None = None
    hora_sugerida: time | None = None
    campos_ambiguos: list[AmbiguousField] = Field(default_factory=list, max_length=4)
    pagina_origem: int | None = Field(default=None, ge=1, le=10, strict=True)
    trecho_origem: str = Field(min_length=1, max_length=1000)

    @field_validator("data_sugerida", mode="before")
    @classmethod
    def iso_date_only(cls, value):
        if value is not None and (not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value)):
            raise ValueError("Data deve ser ISO ou nula.")
        return value

    @field_validator("hora_sugerida", mode="before")
    @classmethod
    def local_time_only(cls, value):
        if value is not None and (not isinstance(value, str) or not re.fullmatch(r"\d{2}:\d{2}(:00)?", value)):
            raise ValueError("Hora local deve ser HH:MM ou nula.")
        return value


class ExtractionData(BaseModel):
    model_config = ConfigDict(extra="forbid")
    candidatos: list[CandidateData] = Field(max_length=_MAX_CANDIDATES)


class ProviderExtractionData(ExtractionData):
    disciplina: str | None = Field(default=None, min_length=1, max_length=200)


@dataclass
class ExtractionResult:
    candidates: list[CandidateData]
    unsupported_dates: int = 0


_INVISIBLE_RE = re.compile(r"[\u00ad\u200b-\u200d\ufeff]")
_DASH_RE = re.compile(r"[\u2010-\u2015\u2212]")
_TOKEN_RE = re.compile(r"[^\W_]+(?:[/:.][^\W_]+)*")
_ACCENT_GROUPS = {
    "a": "àáâãä", "e": "éêë", "i": "íï", "o": "óôõö", "u": "úü", "c": "ç", "n": "ñ",
}
_ACCENTED_LETTERS = "".join(_ACCENT_GROUPS.values())
_ACCENT_MOJIBAKE = {
    misdecoded: letter
    for letter in _ACCENTED_LETTERS + _ACCENTED_LETTERS.upper()
    for encoding in ("latin-1", "cp1252")
    if "\ufffd" not in (misdecoded := letter.encode("utf-8").decode(encoding, errors="replace"))
}
_ACCENT_MOJIBAKE_RE = re.compile("|".join(map(re.escape, _ACCENT_MOJIBAKE)))
_COMBINING_MARK = r"[\u0300-\u036f]"
_ACCENTED_LETTER = rf"(?:[{_ACCENTED_LETTERS}]|[{''.join(_ACCENT_GROUPS)}]{_COMBINING_MARK}+)"
_SOURCE_DASH = r"[-\u2010-\u2015\u2212]"
_PDF_SPACING_MARKS = {"a": r"´`ˆ˜", "e": "´ˆ", "i": "´", "o": "´ˆ˜", "u": "´", "c": "¸"}
_PDF_MARK_RE = re.compile(r"([´`ˆ˜¸])([aeiouc])", re.IGNORECASE)
_WEEKDAY_JOIN_RE = re.compile(r'\b(?:segunda|ter[c"\ufffd]a|quarta|quinta|sexta)([ -])feira\b')
_WEEKDAYS = ("segunda", "terca", "quarta", "quinta", "sexta", "sabado", "domingo")
_DATED_EXAM_ROW_RE = re.compile(
    r"(?:\d{1,2}[.)]?\s+)?(?P<label>prova\s+(?:[1-9]\d?|substitutiva|final))"
    r"(?:\s*\(p[1-9]\d?\))?\s*[-:]\s*\d{1,2}/\d{1,2}(?:/(?:\d{2}|\d{4}))?"
    rf"\s*\((?P<weekday>{'|'.join(_WEEKDAYS)})(?:[ -]feira)?\)\.?"
)


def normalize(value: str) -> str:
    cleaned = unicodedata.normalize("NFKC", value)
    cleaned = _INVISIBLE_RE.sub("", cleaned)
    cleaned = _DASH_RE.sub("-", cleaned)
    cleaned = re.sub(r"(\d)\s*/\s*(\d)", r"\1/\2", cleaned)
    return " ".join(cleaned.split()).casefold()


def _tokens(value: str) -> list[str]:
    return _TOKEN_RE.findall(normalize(value))


_ORDINAL_TOKEN_RE = re.compile(r"^(\d{1,2})([ao])$")


def _match_token_at(source_tokens: list[str], index: int, token: str) -> int:
    if index >= len(source_tokens):
        return 0
    if source_tokens[index] == token:
        return 1
    ordinal = _ORDINAL_TOKEN_RE.fullmatch(token)
    if (
        ordinal is not None
        and index + 1 < len(source_tokens)
        and source_tokens[index] == ordinal[1]
        and source_tokens[index + 1] == ordinal[2]
    ):
        return 2
    return 0


def _tokens_match_same_line(evidence_tokens: list[str], source_raw: str) -> bool:
    if not evidence_tokens:
        return False
    needed = set(evidence_tokens)
    for line in source_raw.splitlines():
        if needed <= set(_tokens(line)):
            return True
    return False


def _find_token_segment(source_tokens: list[str], start_pos: int, toks: list[str], max_gap: int) -> int | None:
    n = len(toks)
    for start in range(start_pos, len(source_tokens)):
        step = _match_token_at(source_tokens, start, toks[0])
        if not step:
            continue
        si = start + step
        ti = 1
        max_end = min(len(source_tokens), start + n + max_gap)
        while ti < n and si < max_end:
            consumed = _match_token_at(source_tokens, si, toks[ti])
            if consumed and si + consumed <= max_end:
                ti += 1
                si += consumed
            else:
                si += 1
        if ti == n:
            return si
    return None


def _evidence_in_source(evidence_raw: str, source_raw: str, *, max_gap: int = 8, allow_same_line: bool = True) -> bool:
    norm_evidence = normalize(evidence_raw)
    norm_source = normalize(source_raw)
    if not norm_evidence:
        return False
    if norm_evidence in norm_source:
        return True
    segments = [seg.strip() for seg in re.split(r"\.{3,}|…", evidence_raw) if seg.strip()]
    seg_tokens = [toks for seg in segments if (toks := _tokens(seg))]
    source_tokens = _tokens(source_raw)
    if not seg_tokens or not source_tokens:
        return False
    pos = 0
    matched_ordered = True
    for toks in seg_tokens:
        found_end = _find_token_segment(source_tokens, pos, toks, max_gap)
        if found_end is None:
            matched_ordered = False
            break
        pos = found_end
    if matched_ordered:
        return True
    if allow_same_line and len(seg_tokens) == 1:
        return _tokens_match_same_line(seg_tokens[0], source_raw)
    return False


def extract_pages(content: bytes, config: ProcessingConfig) -> list[TextPage]:
    if not content.startswith(b"%PDF-") or len(content) > 10 * 1024 * 1024:
        raise ProcessingError("pdf_invalido")
    try:
        reader = PdfReader(io.BytesIO(content))
        if reader.is_encrypted:
            raise ProcessingError("pdf_protegido")
        if not 1 <= len(reader.pages) <= config.max_pages:
            raise ProcessingError("limite_paginas")
        pages = []
        size = 0
        for number, page in enumerate(reader.pages, 1):
            value = page.extract_text() or ""
            size += len(value.encode("utf-8"))
            if size > config.max_text_bytes:
                raise ProcessingError("limite_paginas")
            pages.append(TextPage(number, value))
    except ProcessingError:
        raise
    except Exception:
        raise ProcessingError("pdf_invalido") from None
    if not any(page.texto.strip() for page in pages):
        raise ProcessingError("pdf_sem_texto")
    return pages


MONTHS = "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split()
SHORT_MONTHS = "jan fev mar abr mai jun jul ago set out nov dez".split()

_TIME_EXPR = r"(\d{1,2})\s*(?::(\d{2})|h(?:(?:\s*(\d{2}))?(?:\s*min\b)?|s\b|rs\b|oras?\b)(?![a-z]))"
_TIME_END_GUARD = r"(?![\d:]|\s*/\s*\d|-\d{2}-\d{2,4}|\.\d{2}\.\d{2,4})"
_TIME_RE = re.compile(rf"(?<![\d:]){_TIME_EXPR}{_TIME_END_GUARD}", re.IGNORECASE)
_DURATION_LENGTH_PATTERNS = (
    re.compile(r"\b(?:dura[çc][ãa]o|prazo)(?:\s+de)?\s+\d{1,2}\s*h(?:s|oras?)?\b", re.IGNORECASE),
    re.compile(r"\b(?:em\s+at[eé]|por)\s+\d{1,2}\s*h(?:s|oras?)?\b", re.IGNORECASE),
)
_DURATION_RANGE_RE = re.compile(
    rf"(?<![\d:])(?:das?\s+|de\s+)?{_TIME_EXPR}\s*(?:[àa]s?|at[eé](?:\s+[àa]s?)?)\s*{_TIME_EXPR}{_TIME_END_GUARD}",
    re.IGNORECASE,
)
_BARE_START_DURATION_RE = re.compile(
    rf"\bdas?\s+(\d{{1,2}})\s*(?:[àa]s?|at[eé](?:\s+[àa]s?)?)\s*{_TIME_EXPR}{_TIME_END_GUARD}",
    re.IGNORECASE,
)
_STRUCTURED_TITLE_PREFIX_RE = re.compile(
    r"^(prova|avalia[çc][ãa]o|exame|trabalho|entrega|projeto|semin[áa]rio)(?:[ \t]+\d{1,4})?[ \t]*[-–—:][ \t]*",
    re.IGNORECASE,
)
_STRUCTURED_PREFIX_BY_KIND = {
    "prova": {"prova", "avaliação", "avaliacao", "exame"},
    "trabalho": {"trabalho", "entrega", "projeto", "seminário", "seminario"},
}
_ORDINAL_TITLE_RE = re.compile(r"^(prova|trabalho)\s+[1-9]\d{0,2}$")
_ASSESSMENT_MARKERS = {
    "prova": (
        re.compile(r"\b(provas?|exames?|p[1-9]|pf|ps|substitutiva)\b"),
        re.compile(r"\bavalia[çc](?:[ãa]o|[õo]es)\b"),
    ),
    "trabalho": (
        re.compile(r"\b(trabalhos?|t[1-9]|entregas?\s+avaliativas?)\b"),
        re.compile(r"\bprojetos?\s+(?:final|avaliativos?)\b"),
        re.compile(r"\b(?:semin[áa]rios?|relat[óo]rios?)\s+avaliativos?\b"),
    ),
}
_VERBOSE_TITLE_VERB_PATTERNS = (
    re.compile(r"\bser[áa]\s+(?:realizada?|aplicada?|feita|a\s+de)\b", re.IGNORECASE),
    re.compile(r"\b(?:ocorrer[áa]|acontecer[áa]|foi\s+definid[ao]|encerrando\s+o\s+ciclo)\b", re.IGNORECASE),
    re.compile(r"\b(?:marcad[ao]\s+para|est[áa]\s+agendad[ao]|teremos\s+a\s+(?:prova|avalia[çc][ãa]o))\b", re.IGNORECASE),
)
_ASSESSMENT_NOUN_RE = re.compile(r"\b(?:avalia[çc][ãa]o|prova|exame|trabalho)\b", re.IGNORECASE)
_ASSESSMENT_MODIFIERS_RE = re.compile(
    r"^(?:\s+(?:te[óo]ric[ao]|pr[áa]tic[ao]|escrit[ao]|regular|final|parcial|substitutiva|individual))*\s+"
    r"(?:ser[áa]\s+(?:a\s+)?)?(?:de|da|do|sobre)\s+",
    re.IGNORECASE,
)
_TRAILING_CLAUSE_MARKERS = (
    re.compile(r"[,;.]"),
    re.compile(r"\b(?:ser[áa]|ocorrer[áa]|acontecer[áa]|foi\s+definid[ao]|marcad[ao]|agendad[ao]|que\s+ocorrer[áa])\b", re.IGNORECASE),
    re.compile(r"\b(?:no\s+dia|em\s+\d|das?\s+\d|[àa]s?\s+\d)", re.IGNORECASE),
    re.compile(r"\b(?:na\s+(?:segunda|ter[çc]a|quarta|quinta|sexta|s[áa]bado|domingo|sala)|no\s+(?:audit[óo]rio|laborat[óo]rio|bloco))\b", re.IGNORECASE),
)
_EXPLICIT_FIXED_LABEL_RE = re.compile(r"\b(?:prova\s+\d+|trabalho\s+\d+|p[1-9]\b|t[1-9]\b)", re.IGNORECASE)
_NAMED_LABEL_PATTERNS = (
    re.compile(r"\bprova\s+(?:\d+|substitutiva|final|de\s+segunda\s+chamada)\b", re.IGNORECASE),
    re.compile(r"\btrabalho\s+(?:\d+|final)\b", re.IGNORECASE),
)
_SUBJECT_HEADER_RE = re.compile(
    r"^[ \t|#]*(?:disciplina|mat[ée]ria|componente curricular)(?:[ \t]*[:=|–—-][ \t]*|\t+)([^|\n\r]+)",
    re.IGNORECASE | re.MULTILINE,
)
_SUBJECT_CODE_RE = re.compile(r"^[A-Z]{2,}\d{3,}(?:[ \t]*[-–—:][ \t]*|\s+|$)")
_SUBJECT_ALIAS_PATTERNS = (
    re.compile(r"[ \t]+[-–—][ \t]+([A-Z][A-Z0-9]{1,14})$"),
    re.compile(r"[ \t]*\(([A-Z][A-Z0-9]{1,14})\)$"),
)
_SUBJECT_CONNECTORS = frozenset("a as o os à às ao aos de da das do dos e em na nas no nos para por com ou".split())
_TITLE_SUFFIX_SEPARATORS = frozenset("-–—:")
_UNCERTAIN_TIME_RE = re.compile(
    r"\bhor(?:a\b|[áa]rio\b)(?:\s*:\s*|\s+)(?:a\s+(?:definir|confirmar)|indefinid[oa])\b",
    re.IGNORECASE,
)
_ADMIN_POLICY_PATTERNS = (
    re.compile(r"\b(?:pedidos?\s+de\s+segunda\s+chamada|protocolados?\s+na\s+secretaria)\b", re.IGNORECASE),
    re.compile(r"\b(?:justificativa\s+documental|revis[ãa]o\s+de\s+men[çc][ãa]o)\b", re.IGNORECASE),
)


def _strip_duration_lengths(value: str) -> str:
    cleaned = value
    for pattern in _DURATION_LENGTH_PATTERNS:
        cleaned = pattern.sub(" ", cleaned)
    return cleaned


def _has_assessment_marker(kind: Kind, text: str) -> bool:
    return any(pattern.search(text) for pattern in _ASSESSMENT_MARKERS[kind])


def _match_structured_title(text: str) -> tuple[str, str] | None:
    match = _STRUCTURED_TITLE_PREFIX_RE.match(text)
    if not match:
        return None
    tail = text[match.end():].strip()
    if not tail:
        return None
    return match.group(1), tail


def extract_reference_year(pages: list[TextPage]) -> int | None:
    for page in pages:
        match = re.search(r"\b(20\d{2})\s*[/.-]\s*[12]\b", page.texto)
        if match:
            return int(match[1])
    for page in pages:
        match = re.search(
            r"\b(?:semestre|ano\s+letivo|per[ií]odo(?:\s+letivo)?)\b[^.\n]{0,40}\b(20\d{2})\b",
            page.texto,
            re.IGNORECASE,
        )
        if match:
            return int(match[1])
    for page in pages:
        dates = dates_in_evidence(page.texto)
        if dates:
            return min(d.year for d in dates)
    return None


def dates_in_evidence(value: str, *, default_year: int | None = None) -> set[date]:
    found = set()
    lowered = value.casefold()
    triples = [(int(y), int(m), int(d)) for d, m, y in
               re.findall(r"(?<!\d)(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?!\d)", lowered)]
    triples += [(int(y), int(m), int(d)) for d, m, y in
                re.findall(r"(?<!\d)(\d{1,2})\.(\d{1,2})\.(\d{4})(?!\d)", lowered)]
    triples += [(int(y), int(m), int(d)) for y, m, d in
                re.findall(r"(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)", lowered)]
    triples += [(2000 + int(y), int(m), int(d)) for d, m, y in
                re.findall(r"(?<!\d)(\d{1,2})[/-](\d{1,2})[/-](\d{2})(?!\d)", lowered)]
    triples += [(2000 + int(y), int(m), int(d)) for d, m, y in
                re.findall(r"(?<!\d)(\d{1,2})\.(\d{1,2})\.(\d{2})(?!\d)", lowered)]
    for index, month in enumerate(MONTHS, 1):
        month_pattern = "mar[cç]o" if month == "março" else month
        triples += [(int(y), index, int(d)) for d, y in re.findall(
            rf"(?<!\d)(\d{{1,2}})[/\s-]+(?:de\s+)?{month_pattern}\b(?:,?\s*(?:de\s+)?|[/\s-]+)((?:19|20)\d{{2}})(?!\d)", lowered)]
        triples += [(2000 + int(y), index, int(d)) for d, y in re.findall(
            rf"(?<!\d)(\d{{1,2}})[/\s-]+(?:de\s+)?{month_pattern}\b(?:[/\-]|\s+de\s+)(\d{{2}})(?![\d:]|\s*h\b)", lowered)]
    for index, short_month in enumerate(SHORT_MONTHS, 1):
        triples += [(int(y), index, int(d)) for d, y in re.findall(
            rf"(?<!\d)(\d{{1,2}})[/\s-]+(?:de\s+)?{short_month}\b\.?(?:,?\s*(?:de\s+)?|[/\s-]+)((?:19|20)\d{{2}})(?!\d)", lowered)]
        triples += [(2000 + int(y), index, int(d)) for d, y in re.findall(
            rf"(?<!\d)(\d{{1,2}})[/\s-]+(?:de\s+)?{short_month}\b\.?(?:[/\-]|\s+de\s+)(\d{{2}})(?![\d:]|\s*h\b)", lowered)]
    if default_year is not None:
        triples += [(default_year, int(m), int(d)) for d, m in
                    re.findall(r"(?<!\d)(\d{1,2})/(\d{1,2})(?![/\d])", lowered)]
        year_ahead = r"(?!(?:(?:,?\s*(?:de\s+)?|[/\s-]+)(?:19|20)\d{2}\b|(?:[/\-]|\s+de\s+)\d{2}(?![\d:]|\s*h\b)))"
        for index, month in enumerate(MONTHS, 1):
            month_pattern = "mar[cç]o" if month == "março" else month
            triples += [(default_year, index, int(d)) for d in re.findall(
                rf"(?<!\d)(\d{{1,2}})\s+(?:de\s+)?{month_pattern}\b{year_ahead}", lowered)]
        for index, short_month in enumerate(SHORT_MONTHS, 1):
            triples += [(default_year, index, int(d)) for d in re.findall(
                rf"(?<!\d)(\d{{1,2}})\s+(?:de\s+)?{short_month}\b\.?(?!\.){year_ahead}", lowered)]
    for year, month, day in triples:
        try:
            found.add(date(year, month, day))
        except ValueError:
            pass
    return found


def _parse_time(hour_s: str, min1: str | None, min2: str | None) -> time | None:
    try:
        return time(int(hour_s), int(min1 or min2 or 0))
    except ValueError:
        return None


def times_in_evidence(value: str) -> set[time]:
    cleaned = _strip_duration_lengths(value)
    found = set()
    for match in _TIME_RE.finditer(cleaned):
        parsed = _parse_time(match[1], match[2], match[3])
        if parsed is not None:
            found.add(parsed)
    return found


def _bare_start_duration_hours(cleaned: str, hours: set[time]) -> tuple[set[time], time] | None:
    bare_matches = list(_BARE_START_DURATION_RE.finditer(cleaned))
    if len(bare_matches) != 1:
        return None
    bm = bare_matches[0]
    start_t = _parse_time(bm[1], None, None)
    end_t = _parse_time(bm[2], bm[3], bm[4])
    if start_t is not None and end_t is not None and start_t < end_t and hours == {end_t}:
        return {start_t, end_t}, start_t
    return None


def _duration_range_start(cleaned: str, hours: set[time]) -> time | None:
    matches = list(_DURATION_RANGE_RE.finditer(cleaned))
    if len(matches) != 1:
        return None
    m = matches[0]
    start_t = _parse_time(m[1], m[2], m[3])
    end_t = _parse_time(m[4], m[5], m[6])
    if start_t is not None and end_t is not None and start_t < end_t and {start_t, end_t} == hours:
        return start_t
    return None


def resolve_evidence_hours(value: str) -> tuple[set[time], time | None]:
    """Retorna (todos os horários encontrados, horário inicial inequívoco ou None)."""
    cleaned = _strip_duration_lengths(value)
    hours = times_in_evidence(cleaned)
    has_or = bool(re.search(r"\bou\b", cleaned.casefold()))
    if not has_or:
        bare = _bare_start_duration_hours(cleaned, hours)
        if bare is not None:
            return bare
    if len(hours) <= 1:
        return hours, next(iter(hours), None)
    if len(hours) == 2 and not has_or:
        start_t = _duration_range_start(cleaned, hours)
        if start_t is not None:
            return hours, start_t
    return hours, None


def _unaccented(text: str) -> str:
    return "".join(char for char in unicodedata.normalize("NFD", text) if not unicodedata.combining(char))


def _without_split_accents(text: str) -> str:
    return _PDF_MARK_RE.sub(
        lambda match: match[2] if match[1] in _PDF_SPACING_MARKS.get(match[2].casefold(), "") else match[0],
        text.replace("´ı", "´i"),
    )


def _dated_exam_from_line(line: str, pagina: int | None, year: int | None) -> CandidateData | None:
    original = line.strip()
    if len(original) > 1000:
        return None
    evidence = _unaccented(normalize(_without_split_accents(original)))
    match = _DATED_EXAM_ROW_RE.fullmatch(evidence)
    if match is None:
        return None
    dates = dates_in_evidence(evidence, default_year=year)
    exam_date = next(iter(dates)) if len(dates) == 1 else None
    if exam_date is not None and _WEEKDAYS[exam_date.weekday()] != match["weekday"]:
        exam_date = None
    return CandidateData(
        titulo=match["label"].title(), tipo="prova", pagina_origem=pagina,
        data_sugerida=exam_date.isoformat() if exam_date else None, trecho_origem=original,
    )


def _dated_exam_rows(pages: list[TextPage], year: int | None) -> list[CandidateData]:
    """Recupera provas de linhas que informam data numérica e dia da semana."""
    rows = []
    for page in pages:
        for line in page.texto.splitlines():
            row = _dated_exam_from_line(line, page.pagina, year)
            if row is not None:
                rows.append(row)
    return rows


def _exam_row_key(item: CandidateData, dates: set[date]) -> tuple[int | None, str, frozenset[date]]:
    label = normalize(item.titulo)
    if re.fullmatch(r"p[1-9]\d?", label):
        label = f"prova {label[1:]}"
    return item.pagina_origem, label, frozenset(dates)


def _is_ordinal_char(text: str, index: int, char: str) -> bool:
    if char not in ("a", "o") or index <= 0 or not text[index - 1].isdigit():
        return False
    return index + 1 == len(text) or not text[index + 1].isalnum()


def _char_source_pattern(text: str, index: int, weekday_joins: set[int]) -> str:
    char = text[index]
    if index in weekday_joins:
        return rf"(?:\s+|\s*{_SOURCE_DASH}\s*)"
    if _is_ordinal_char(text, index, char):
        ordinal_mark = "ª" if char == "a" else "º"
        return rf"\s*[{char}{ordinal_mark}{_ACCENT_GROUPS[char]}]{_COMBINING_MARK}*"
    if char in _ACCENT_GROUPS:
        letters = rf"[{char}{_ACCENT_GROUPS[char]}]{_COMBINING_MARK}*"
        marks = _PDF_SPACING_MARKS.get(char)
        return rf"(?:{letters}|[{re.escape(marks)}]{char})" if marks else letters
    if char == " ":
        return r"\s+"
    if char == "-":
        return _SOURCE_DASH
    if char == "/" and text[index - 1:index].isdigit() and text[index + 1:index + 2].isdigit():
        return r"\s*/\s*"
    if char in ('"', "\ufffd") and (text[index - 1:index].isalpha() or text[index + 1:index + 2].isalpha()):
        # O provedor às vezes substitui uma letra acentuada por aspas ou U+FFFD.
        return rf"(?:{re.escape(char)}|{_ACCENTED_LETTER})"
    return re.escape(char)


def _restore_source_excerpt(excerpt: str, source: str) -> str | None:
    """Recupera uma citação contínua, preservando os caracteres da página."""
    decoded = _ACCENT_MOJIBAKE_RE.sub(lambda match: _ACCENT_MOJIBAKE[match[0]], unescape(excerpt))
    text = _unaccented(normalize(_without_split_accents(decoded)))
    if not text:
        return None
    weekday_joins = {match.start(1) for match in _WEEKDAY_JOIN_RE.finditer(text)}
    parts = [_char_source_pattern(text, index, weekday_joins) for index in range(len(text))]
    pattern = re.compile(r"(?<!\w)" + "".join(parts) + r"(?!\w)", re.IGNORECASE)
    original = None
    for match in pattern.finditer(source):
        if original is not None and match[0] != original:
            return None
        original = match[0]
    return original


def _discipline_from_document(sources: list[str], suggested: str | None) -> str | None:
    names = {}
    for source in sources:
        for match in _SUBJECT_HEADER_RE.finditer(source.replace("**", "")):
            name = _SUBJECT_CODE_RE.sub("", match[1].strip()).strip()
            if 1 < len(name) <= 200 and any(char.isalpha() for char in name):
                names[normalize(_unaccented(name))] = name
    if names:
        return next(iter(names.values())) if len(names) == 1 else None
    if suggested and any(char.isalpha() for char in suggested):
        name = normalize(_unaccented(suggested))
        pattern = re.compile(rf"(?<!\w){re.escape(name)}(?!\w)")
        if any(pattern.search(normalize(_unaccented(source))) for source in sources):
            return suggested.strip()
    return None


def _subject_name_and_alias(value: str) -> tuple[str, str | None]:
    name = value.strip()
    for pattern in _SUBJECT_ALIAS_PATTERNS:
        match = pattern.search(name)
        if match:
            alias = match[1]
            if not re.fullmatch(r"[IVX]+", alias):
                return name[:match.start()].rstrip(), alias
    return name, None


def _discipline_abbreviation(name: str) -> str:
    name, alias = _subject_name_and_alias(name)
    if alias:
        return alias
    words = re.findall(r"[^\W\d_]+|\d+", name)
    initials = []
    for index, word in enumerate(words):
        if word.casefold() in _SUBJECT_CONNECTORS:
            continue
        if word.isdecimal() or (index > 0 and index == len(words) - 1 and re.fullmatch(r"[IVX]+", word)):
            initials.append(word)
        else:
            initials.append(word[0].upper())
    return "".join(initials)


def _split_title_suffix(titulo: str) -> tuple[str, str] | None:
    length = len(titulo)
    for index, char in enumerate(titulo):
        if char in _TITLE_SUFFIX_SEPARATORS and 0 < index < length - 1 and titulo[index - 1].isspace() and titulo[index + 1].isspace():
            left = titulo[:index].rstrip()
            right = titulo[index + 1:].lstrip()
            return (left, right) if left and right else None
    return None


def _title_without_discipline(titulo: str, evidence: str, kind: Kind, subject: str, abbreviation: str) -> str:
    split = _split_title_suffix(titulo)
    if split:
        left, right = split
        subject_name, _ = _subject_name_and_alias(subject)
        suffix_name, _ = _subject_name_and_alias(right)
        accepted_suffixes = {normalize(_unaccented(value)) for value in (
            subject_name, _discipline_abbreviation(subject), abbreviation,
        )}
        if normalize(_unaccented(suffix_name)) in accepted_suffixes:
            titulo = left
    ordinal = _ORDINAL_TITLE_RE.fullmatch(normalize(titulo))
    if ordinal and ordinal[1] == kind:
        cleaned_evidence = evidence.replace("**", "")
        labels = {
            " ".join(label.split())
            for pattern in _NAMED_LABEL_PATTERNS
            for label in pattern.findall(cleaned_evidence)
            if label.casefold().startswith(kind)
        }
        if len(labels) == 1:
            return next(iter(labels))
    return titulo


def _title_grounded_in_evidence(
    titulo: str,
    trecho_origem: str,
    tipo: Kind,
    page_source: str = "",
) -> bool:
    def title_matches(label: str, source: str) -> bool:
        # Títulos podem restaurar acentos perdidos pelo PDF. A validação do
        # próprio trecho de origem continua independente e mais estrita.
        return _evidence_in_source(_unaccented(label), _unaccented(source), max_gap=4, allow_same_line=False)

    if title_matches(titulo, trecho_origem):
        return True
    ordinal = _ORDINAL_TITLE_RE.fullmatch(normalize(titulo))
    if ordinal:
        return (
            ordinal.group(1) == tipo
            and not _EXPLICIT_FIXED_LABEL_RE.search(trecho_origem)
            and _has_assessment_marker(tipo, normalize(trecho_origem))
        )
    structured = _match_structured_title(titulo.strip())
    if not structured:
        return False
    prefix, tail = structured
    if prefix.casefold() not in _STRUCTURED_PREFIX_BY_KIND[tipo]:
        return False
    if not _tokens(tail):
        return False
    return title_matches(tail, trecho_origem) or (bool(page_source) and title_matches(tail, page_source))


def _clean_verbose_title(titulo: str, tipo: Kind) -> str:
    """Se o modelo copiou uma frase narrativa inteira como título, extrai 'Prova/Trabalho - <Matéria>'."""
    text = titulo.strip()
    if not any(pattern.search(text) for pattern in _VERBOSE_TITLE_VERB_PATTERNS):
        return text
    subject_tail = None
    for noun_match in _ASSESSMENT_NOUN_RE.finditer(text):
        rest = text[noun_match.end():]
        prep_match = _ASSESSMENT_MODIFIERS_RE.match(rest)
        if prep_match:
            subject_tail = rest[prep_match.end():]
            break
    if not subject_tail:
        return text
    cut_positions = [m.start() for pat in _TRAILING_CLAUSE_MARKERS if (m := pat.search(subject_tail)) is not None]
    subject = (subject_tail[:min(cut_positions)] if cut_positions else subject_tail).strip(" -–—:,.")
    if len(subject) < 2:
        return text
    label = "Prova" if tipo == "prova" else "Trabalho"
    return f"{label} - {subject}"


def _sort_and_index_candidates(candidates: list[CandidateData]) -> list[CandidateData]:
    """Ordena cronologicamente e padroniza a numeração 'Prova X - <Tema>' sem sobrescrever rótulos fixos do texto."""
    indexed = list(enumerate(candidates))
    indexed.sort(key=lambda pair: (
        pair[1].data_sugerida is None,
        pair[1].data_sugerida or date.max,
        pair[1].hora_sugerida is None,
        pair[1].hora_sugerida or time.max,
        pair[0],
    ))
    ordered = [item for _, item in indexed]
    counters = {"prova": 0, "trabalho": 0}
    for item in ordered:
        structured = _match_structured_title(item.titulo.strip())
        ordinal = _ORDINAL_TITLE_RE.fullmatch(normalize(item.titulo))
        if not (structured or ordinal) or _EXPLICIT_FIXED_LABEL_RE.search(item.trecho_origem):
            continue
        prefix = "Prova" if item.tipo == "prova" else "Trabalho"
        counters[item.tipo] += 1
        item.titulo = f"{prefix} {counters[item.tipo]}"
        if structured:
            item.titulo += f" - {structured[1]}"
    return ordered


def _ground_excerpt_and_title(
    item: CandidateData,
    source: str,
    subject: str | None,
    abbreviation: str,
) -> str | None:
    if item.trecho_origem not in source:
        restored = _restore_source_excerpt(item.trecho_origem, source)
        if restored is not None and len(restored) <= 1000:
            item.trecho_origem = restored
        elif not _evidence_in_source(item.trecho_origem, source):
            return "evidence_mismatch"
    if subject:
        item.titulo = _title_without_discipline(item.titulo, item.trecho_origem, item.tipo, subject, abbreviation)
    if not _title_grounded_in_evidence(item.titulo, item.trecho_origem, item.tipo, source):
        restored_title = _restore_source_excerpt(item.titulo, item.trecho_origem)
        if restored_title is None or len(restored_title) > _MAX_TITLE_LENGTH:
            return "title_mismatch"
        item.titulo = restored_title
    item.titulo = _clean_verbose_title(item.titulo, item.tipo)
    return None


def _match_literal_exam_row(
    item: CandidateData,
    evidence_dates: set[date],
    ambiguous: set[str],
    *,
    has_time_signal: bool,
    is_literal_row: bool,
    rows_by_key: dict[tuple[int | None, str, frozenset[date]], CandidateData],
    rows_with_explicit_time: set[tuple[int | None, str, frozenset[date]]],
) -> bool:
    if item.tipo != "prova":
        return True
    row_key = _exam_row_key(item, evidence_dates)
    literal = rows_by_key.get(row_key)
    if is_literal_row:
        return row_key not in rows_with_explicit_time
    if literal is None:
        return True
    if not has_time_signal:
        return False
    # Uma citação mais longa pode trazer a hora na linha seguinte.
    item.titulo = literal.titulo
    item.data_sugerida = literal.data_sugerida
    if item.data_sugerida is not None:
        ambiguous.discard("data")
    rows_with_explicit_time.add(row_key)
    return True


def _assign_candidate_time(
    item: CandidateData,
    hours: set[time],
    unambiguous_start: time | None,
    class_starts: dict[int, time] | None,
    ambiguous: set[str],
    uncertain_time: bool,
) -> None:
    if (len(hours) > 1 and unambiguous_start is None) or uncertain_time:
        ambiguous.add("hora")
    date_or_time_ambiguous = bool({"data", "hora"}.intersection(ambiguous))
    if not hours and class_starts is not None and item.tipo == "prova" and item.data_sugerida is not None and not date_or_time_ambiguous:
        item.hora_sugerida = class_starts.get(item.data_sugerida.weekday())
        if item.hora_sugerida is None:
            ambiguous.add("hora")
        return
    if item.hora_sugerida is not None:
        if item.data_sugerida is None or "hora" in ambiguous or item.hora_sugerida != unambiguous_start:
            item.hora_sugerida = None
            ambiguous.add("hora")
        return
    if item.data_sugerida is not None and not date_or_time_ambiguous:
        item.hora_sugerida = unambiguous_start


def _resolve_candidate_schedule(
    item: CandidateData,
    evidence: str,
    reference_year: int | None,
    class_starts: dict[int, time] | None,
    *,
    is_literal_row: bool,
    rows_by_key: dict[tuple[int | None, str, frozenset[date]], CandidateData],
    rows_with_explicit_time: set[tuple[int | None, str, frozenset[date]]],
    result: ExtractionResult,
) -> bool:
    evidence_dates = dates_in_evidence(evidence, default_year=reference_year)
    ambiguous = set(item.campos_ambiguos)
    hours, unambiguous_start = resolve_evidence_hours(evidence)
    uncertain_time = bool(_UNCERTAIN_TIME_RE.search(evidence))
    if not _match_literal_exam_row(
        item,
        evidence_dates,
        ambiguous,
        has_time_signal=bool(hours or uncertain_time),
        is_literal_row=is_literal_row,
        rows_by_key=rows_by_key,
        rows_with_explicit_time=rows_with_explicit_time,
    ):
        return False
    # Aceitar ano completo, abreviado (DD/MM/AA) ou ano de referência explícito no plano/oferta.
    # Sem referência de ano no documento/oferta, não completar usando o relógio.
    if item.data_sugerida is not None and evidence_dates != {item.data_sugerida}:
        item.data_sugerida = None
        result.unsupported_dates += 1
        ambiguous.add("data")
    if item.data_sugerida is None:
        ambiguous.add("data")
    _assign_candidate_time(item, hours, unambiguous_start, class_starts, ambiguous, uncertain_time)
    item.campos_ambiguos = sorted(ambiguous)
    return True


def _is_candidate_assessment(item: CandidateData, evidence: str) -> bool:
    # Defesa conservadora: rótulos de aula/bibliografia/regras administrativas não viram provas.
    title = normalize(item.titulo)
    if re.match(r"^(aula|bibliografia|refer[eê]ncias?|leitura|feriado|crit[eé]rios?|sistema|m[eé]todo)\b", title):
        return False
    if item.data_sugerida is None and any(pattern.search(item.trecho_origem) for pattern in _ADMIN_POLICY_PATTERNS):
        return False
    return _has_assessment_marker(item.tipo, title) or _has_assessment_marker(item.tipo, evidence)


def _resolve_validation_context(
    pages: list[TextPage],
    output: ProviderExtractionData,
    *,
    default_year: int | None,
    reference_subject: str | None,
    reference_schedule: str | None,
) -> tuple[dict[int, str], str | None, str, dict, int, list[CandidateData], dict]:
    sources = {page.pagina: page.texto for page in pages}
    fallback_subject = (
        reference_subject.strip()
        if reference_subject and any(char.isalpha() for char in reference_subject)
        else None
    )
    subject = _discipline_from_document(list(sources.values()), output.disciplina) or fallback_subject
    abbreviation = _discipline_abbreviation(reference_subject or subject) if subject else ""
    class_starts = class_starts_in_plan(sources.values())
    if class_starts is None and reference_schedule:
        class_starts = class_starts_from_schedule(reference_schedule)
    reference_year = default_year or extract_reference_year(pages)
    literal_rows = _dated_exam_rows(pages, reference_year)
    rows_by_key = {
        _exam_row_key(row, dates_in_evidence(normalize(row.trecho_origem), default_year=reference_year)): row
        for row in literal_rows
    }
    return sources, subject, abbreviation, class_starts, reference_year, literal_rows, rows_by_key


def _append_validated_candidate(
    item: CandidateData,
    *,
    is_literal_row: bool,
    sources: dict[int, str],
    subject: str | None,
    abbreviation: str,
    reference_year: int,
    class_starts: dict | None,
    rows_by_key: dict,
    rows_with_explicit_time: set,
    seen: set,
    result: ExtractionResult,
) -> str | None:
    if item.pagina_origem not in sources:
        return "page_mismatch"
    failure = _ground_excerpt_and_title(item, sources[item.pagina_origem], subject, abbreviation)
    if failure is not None:
        return failure
    evidence = normalize(_without_split_accents(unescape(item.trecho_origem)))
    if not _is_candidate_assessment(item, evidence):
        return None
    keep = _resolve_candidate_schedule(
        item, evidence, reference_year, class_starts,
        is_literal_row=is_literal_row,
        rows_by_key=rows_by_key, rows_with_explicit_time=rows_with_explicit_time, result=result,
    )
    if not keep:
        return None
    identity = (normalize(item.titulo), item.data_sugerida, item.hora_sugerida, item.pagina_origem)
    if identity not in seen:
        seen.add(identity)
        result.candidates.append(item)
    return None


def validate_candidates(
    raw: str,
    pages: list[TextPage],
    *,
    default_year: int | None = None,
    reference_subject: str | None = None,
    reference_schedule: str | None = None,
) -> ExtractionResult:
    try:
        output = ProviderExtractionData.model_validate_json(raw)
    except (ValidationError, ValueError):
        raise ProcessingError("falha_ia", reason="schema_invalid") from None
    sources, subject, abbreviation, class_starts, reference_year, literal_rows, rows_by_key = _resolve_validation_context(
        pages,
        output,
        default_year=default_year,
        reference_subject=reference_subject,
        reference_schedule=reference_schedule,
    )
    rows_with_explicit_time = set()
    result = ExtractionResult([])
    seen = set()
    first_failure_reason: str | None = None
    for index, item in enumerate([*output.candidatos, *literal_rows]):
        failure = _append_validated_candidate(
            item,
            is_literal_row=(index >= len(output.candidatos)),
            sources=sources,
            subject=subject,
            abbreviation=abbreviation,
            reference_year=reference_year,
            class_starts=class_starts,
            rows_by_key=rows_by_key,
            rows_with_explicit_time=rows_with_explicit_time,
            seen=seen,
            result=result,
        )
        if failure is not None:
            first_failure_reason = first_failure_reason or failure
    if output.candidatos and not result.candidates and first_failure_reason is not None:
        raise ProcessingError("falha_ia", reason=first_failure_reason)
    result.candidates = _sort_and_index_candidates(result.candidates)[:_MAX_CANDIDATES]
    if abbreviation:
        suffix = f" - {abbreviation}"
        label_limit = _MAX_TITLE_LENGTH - len(suffix)
        for item in result.candidates:
            item.titulo = item.titulo[:label_limit].rstrip() + suffix
    return result
