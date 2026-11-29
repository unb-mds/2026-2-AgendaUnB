from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
import json
import sys
from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import create_engine, event, select
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from src.database.models import Base, CatalogSync
from src.modules.classes import followw, sync


def test_followw_validate_request_and_retry_delay_edge_cases():
    with pytest.raises(followw.CatalogError, match="endpoint_proibido"):
        followw._validate_request("/public/unknown", {})

    with pytest.raises(followw.CatalogError, match="filtros_invalidos"):
        followw._validate_request("/public/classrooms", {"semester": "2026.2"})

    with pytest.raises(followw.CatalogError, match="filtros_invalidos"):
        followw._validate_request("/public/classrooms", {"unit": 1, "semester": "2026.3"})

    with pytest.raises(followw.CatalogError, match="filtros_invalidos"):
        followw._validate_request("/public/classrooms/units", {"extra": "1"})

    assert followw._retry_delay(httpx.Response(429, headers={"Retry-After": "3"}), 0) == pytest.approx(3.0)

    future_http_date = format_datetime(datetime.now(timezone.utc) + timedelta(seconds=15), usegmt=True)
    delay = followw._retry_delay(httpx.Response(429, headers={"Retry-After": future_http_date}), 0)
    assert 0 <= delay <= 20

    bad_date_resp = httpx.Response(429, headers={"Retry-After": "not-a-date"})
    with pytest.raises(followw.CatalogError, match="retry_after_invalido"):
        followw._retry_delay(bad_date_resp, 0)

    out_of_range_resp = httpx.Response(429, headers={"Retry-After": "120"})
    with pytest.raises(followw.CatalogError, match="limite_da_origem"):
        followw._retry_delay(out_of_range_resp, 0)


def test_followw_client_retries_throttles_and_validates_payloads():
    sleep_calls = []
    tick = iter([10.0, 10.2, 10.3, 10.4, 10.5])
    state = {"count": 0}

    def transport_handler(request: httpx.Request) -> httpx.Response:
        state["count"] += 1
        if state["count"] == 1:
            raise httpx.ConnectError("transient network failure", request=request)
        if state["count"] == 2:
            return httpx.Response(503, headers={"Retry-After": "1"})
        return httpx.Response(200, json=[{"id": 673, "code": "FCTE", "name": "Campus Gama"}])

    client = followw.FollowwClient(
        transport=httpx.MockTransport(transport_handler),
        sleep=sleep_calls.append,
        clock=lambda: next(tick),
    )
    units = client.get("/public/classrooms/units")
    assert units == [{"id": 673, "code": "FCTE", "name": "Campus Gama"}]
    assert sleep_calls == pytest.approx([1, 0.8, 1.0, 0.9])

    always_down = followw.FollowwClient(
        transport=httpx.MockTransport(lambda req: (_ for _ in ()).throw(httpx.ConnectError("down", request=req))),
        sleep=lambda _s: None,
        clock=lambda: 0.0,
    )
    with pytest.raises(followw.CatalogError, match="origem_indisponivel"):
        always_down.get("/public/classrooms/units")

    http_404 = followw.FollowwClient(
        transport=httpx.MockTransport(lambda req: httpx.Response(404)),
        sleep=lambda _s: None,
        clock=lambda: 0.0,
    )
    with pytest.raises(followw.CatalogError, match="resposta_http_invalida") as exc:
        http_404.get("/public/classrooms/units")
    assert exc.value.status == 404

    for bad_response in (httpx.Response(200, content=b"{bad"), httpx.Response(200, json=["not-a-dict"])):
        bad_client = followw.FollowwClient(
            transport=httpx.MockTransport(lambda _req, resp=bad_response: resp),
            sleep=lambda _s: None,
            clock=lambda: 0.0,
        )
        with pytest.raises(followw.CatalogError, match="resposta_invalida"):
            bad_client.get("/public/classrooms/units")


def test_followw_normalize_handles_incomplete_conflicting_and_valid_rows():
    unit = {"id": 673}
    subjects = [
        {
            "code": "FGA0138",
            "unit": {"id": 673},
            "classrooms": [
                {"number": "01", "semester": "2026.2", "sigaa_id": "101"},
                {"number": "01", "semester": "2026.2", "sigaa_id": "102"},
                {"number": "02", "semester": "2026.2", "sigaa_id": "201"},
            ],
        }
    ]
    live = [
        {"subject": {}, "number": "01", "semester": "2026.2"},
        {"subject": {"code": "FGA0138", "name": "MDS"}, "number": "01", "semester": "2026.2"},
        {
            "subject": {"code": "fga0138", "name": "MDS", "sigaa_id": 55},
            "number": "02",
            "semester": "2026.2",
            "professors": ["Prof. Ana"],
            "schedule": "35T23",
        },
        {
            "subject": {"code": "FGA0999", "name": "Conflito A"},
            "number": "03",
            "semester": "2026.2",
        },
        {
            "subject": {"code": "FGA0999", "name": "Conflito B"},
            "number": "03",
            "semester": "2026.2",
        },
    ]
    offers, rejected = followw.normalize(live, subjects, unit, "2026.2")
    assert len(offers) == 1
    assert offers[0]["codigo"] == "FGA0138"
    assert offers[0]["oferta_origem_id"] == "201"
    assert [r["code"] for r in rejected] == [
        "identidade_incompleta",
        "identidade_conflitante",
        "identidade_conflitante",
    ]


def test_sync_fetch_and_save_catalog_offers():
    class InvalidUnitsClient:
        def get(self, _path, **_params):
            return [{"id": 1, "name": "A"}, {"id": 1, "name": "Dup"}]

    invalid_client = InvalidUnitsClient()
    with pytest.raises(followw.CatalogError, match="unidades_invalidas"):
        sync._fetch_catalog_offers(invalid_client, ["2026.2"])

    class PartialClient:
        def get(self, path, **_params):
            if path == "/public/classrooms/units":
                return [{"id": 673, "code": "FCTE", "name": "Campus Gama"}]
            if path == "/public/subjects":
                raise followw.CatalogError("indisponivel")
            return [
                {
                    "subject": {"code": "FGA0138", "name": "MDS"},
                    "number": "01",
                    "semester": "2026.2",
                }
            ]

    units, offers, rejected, coverage = sync._fetch_catalog_offers(PartialClient(), ["2026.2"])
    assert len(units) == 1
    assert len(offers) == 1
    assert rejected == []
    assert coverage == [{"unit": 673, "period": "2026.2", "read": 1, "enrichment": "indisponivel"}]

    oid_1, oid_2 = uuid4(), uuid4()
    run = SimpleNamespace(id=uuid4(), created=0, updated=0)
    records = {oid_1: SimpleNamespace(publication_id=None), oid_2: SimpleNamespace(publication_id=None)}
    outcomes = iter(
        [
            {"id": str(oid_1), "acao": "criada"},
            {"id": str(oid_2), "acao": "atualizada"},
            DBAPIError("stmt", {}, SimpleNamespace(sqlstate="23505")),
        ]
    )

    class FakeScalarResult:
        def __init__(self, value):
            self._value = value

        def scalar_one(self):
            return self._value

    class FakeDb:
        @contextmanager
        def begin_nested(self):
            yield

        def execute(self, statement, _params=None):
            if "pg_advisory_xact_lock" in str(statement):
                return FakeScalarResult(None)
            nxt = next(outcomes)
            if isinstance(nxt, Exception):
                raise nxt
            return FakeScalarResult(nxt)

        def get(self, _model, oid):
            return records[oid]

    sample_offer = {"codigo": "FGA0138", "unidade": "673", "ano": 2026, "semestre": 2, "turma": "01"}
    sync_rejected = []
    sync._save_catalog_offers(FakeDb(), run, [sample_offer, sample_offer, sample_offer], sync_rejected)
    assert run.created == 1
    assert run.updated == 1
    assert records[oid_1].publication_id == run.id
    assert len(sync_rejected) == 1
    assert sync_rejected[0]["code"] == "identidade_rejeitada"

    class FatalDb(FakeDb):
        def execute(self, statement, _params=None):
            if "pg_advisory_xact_lock" in str(statement):
                return FakeScalarResult(None)
            raise DBAPIError("stmt", {}, SimpleNamespace(sqlstate="42P01"))

    fatal_db = FatalDb()
    with pytest.raises(DBAPIError):
        sync._save_catalog_offers(fatal_db, run, [sample_offer], [])


def _sqlite_engine_with_pg_locks(*, lock_ok: bool):
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)

    @event.listens_for(engine, "before_cursor_execute", retval=True)
    def rewrite_pg_locks(_conn, _cursor, statement, parameters, _context, _executemany):
        if "pg_try_advisory_lock" in statement:
            return ("select 1" if lock_ok else "select 0"), ()
        if "pg_advisory_unlock" in statement:
            return "select 1", ()
        return statement, parameters

    return engine


def test_sync_synchronize_handles_validation_locking_success_and_failures(monkeypatch):
    engine = _sqlite_engine_with_pg_locks(lock_ok=True)
    try:
        with engine.connect() as conn:
            with pytest.raises(followw.CatalogError, match="periodo_nao_suportado"):
                sync.synchronize(conn, ["invalid"])

        locked_engine = _sqlite_engine_with_pg_locks(lock_ok=False)
        try:
            with locked_engine.connect() as locked_conn:
                with pytest.raises(followw.CatalogError, match="sincronizacao_em_andamento"):
                    sync.synchronize(locked_conn, ["2026.2"])
        finally:
            locked_engine.dispose()

        with Session(engine) as seed_db:
            seed_db.add(CatalogSync(status="executando", periods=["2026.1"], units=[]))
            seed_db.commit()

        class GoodClient:
            def get(self, path, **_params):
                if path == "/public/classrooms/units":
                    return [{"id": 673, "code": "FCTE", "name": "Campus Gama"}]
                if path == "/public/subjects":
                    return []
                return [{"subject": {"code": "FGA0138", "name": "MDS"}, "number": "01", "semester": "2026.2"}]

        good_client = GoodClient()
        monkeypatch.setattr(sync, "_save_catalog_offers", lambda _db, _run, _offers, _rejected: None)
        with engine.connect() as conn:
            summary = sync.synchronize(conn, ["2026.2", "2026.2"], client=good_client)

        assert summary["periods"] == ["2026.2"]
        assert summary["offers"] == 1
        with Session(engine) as verify_db:
            runs = verify_db.scalars(select(CatalogSync)).all()
            assert {r.status: r.error_code for r in runs} == {
                "falha": "execucao_interrompida",
                "concluida": None,
            }

        monkeypatch.setattr(
            sync,
            "_fetch_catalog_offers",
            lambda _client, _periods: (_ for _ in ()).throw(followw.CatalogError("origem_indisponivel")),
        )
        with engine.connect() as conn:
            with pytest.raises(followw.CatalogError, match="origem_indisponivel"):
                sync.synchronize(conn, ["2026.2"], client=good_client)

        monkeypatch.setattr(
            sync,
            "_fetch_catalog_offers",
            lambda _client, _periods: (_ for _ in ()).throw(RuntimeError("boom")),
        )
        with engine.connect() as conn:
            with pytest.raises(followw.CatalogError, match="sincronizacao_falhou"):
                sync.synchronize(conn, ["2026.2"], client=good_client)
    finally:
        engine.dispose()


def test_sync_main_outputs_json_and_exits_on_catalog_error(monkeypatch, capsys):
    @contextmanager
    def fake_connect():
        yield "conn"

    monkeypatch.setattr(sync.engine, "connect", fake_connect)
    monkeypatch.setattr(sync, "synchronize", lambda _conn, periods: {"periods": periods, "offers": 2})
    monkeypatch.setattr(sys, "argv", ["sync", "--period", "2026.2"])

    sync.main()
    assert json.loads(capsys.readouterr().out) == {"periods": ["2026.2"], "offers": 2}

    def raise_catalog_error(_conn, _periods):
        raise followw.CatalogError("falha", path="/public/units", status=503)

    monkeypatch.setattr(sync, "synchronize", raise_catalog_error)
    with pytest.raises(SystemExit) as exc:
        sync.main()
    assert exc.value.code == 1
    assert "HTTP 503" in capsys.readouterr().err
