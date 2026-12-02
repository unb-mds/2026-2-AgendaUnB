"""Prazos reais do parser e responsividade da API, sem rede ou documentos reais."""
import asyncio
import logging
import subprocess
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import httpx
import pytest
from sqlalchemy import select

from src.database.models import Profile, Syllabus
from src.main import app
from src.modules.syllabus import services, upload_validation
from src.modules.syllabus.upload_validation import PdfValidationError, extract_pdf_isolated
from syllabus_samples import make_pdf

pytestmark = pytest.mark.usefixtures("published_offering")


def test_upload_prepares_pdf_with_text_only_on_last_page(api, caplog, monkeypatch):
    client, sessions, _, _ = api
    content = make_pdf([""] * 9 + ["Prova em 20/11/2026"])
    runs = []
    run = subprocess.run

    def capture_run(command, **kwargs):
        runs.append(command)
        return run(command, **kwargs)

    monkeypatch.setattr(subprocess, "run", capture_run)

    with caplog.at_level(logging.INFO):
        response = client.post(
            "/api/v1/syllabus/upload",
            data={"offering_id": "70000000-0000-4000-8000-000000000071"},
            files={"file": ("nome_privado.pdf", content, "application/pdf")},
        )

    assert response.status_code == 202
    assert len(runs) == 1
    assert response.json()["authorizationRequired"] is True
    with sessions() as session:
        plan = session.scalar(select(Syllabus))
        assert plan.prepared_pages[-1]["pagina"] == 10
        assert "Prova em 20/11/2026" in plan.prepared_pages[-1]["texto"]
        assert plan.file_path is None
        assert plan.queued_at is None

    preparations = [record.message for record in caplog.records if record.message.startswith("syllabus_pdf_preparation ")]
    assert len(preparations) == 1
    assert f"result=ok size_bytes={len(content)}" in preparations[0]
    assert all(f"{field}=" in preparations[0] for field in ("duration_ms", "startup_ms", "read_ms"))
    assert "nome_privado.pdf" not in preparations[0]
    assert "Prova em 20/11/2026" not in preparations[0]


def test_parser_deadline_terminates_child(tmp_path, monkeypatch, caplog):
    script = tmp_path / "slow_parser.py"
    script.write_text(
        "import sys, time\n"
        "ready = time.monotonic_ns()\n"
        "sys.stdin.buffer.read()\n"
        "print([ready, time.monotonic_ns()], flush=True)\n"
        "time.sleep(60)\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(upload_validation, "_PARSER_PATH", script)
    processes = []
    popen = subprocess.Popen

    def capture_process(*args, **kwargs):
        process = popen(*args, **kwargs)
        processes.append(process)
        return process

    monkeypatch.setattr(subprocess, "Popen", capture_process)
    started = time.monotonic()
    with caplog.at_level(logging.INFO), pytest.raises(PdfValidationError) as caught:
        extract_pdf_isolated(b"%PDF-synthetic", 10, 40000, 1)

    assert caught.value.code == "timeout"
    assert time.monotonic() - started < 3
    assert len(processes) == 1
    assert processes[0].returncode is not None
    assert "result=timeout" in caplog.text
    assert "startup_ms=None" not in caplog.text


@pytest.mark.parametrize("exit_code", [0, 1])
def test_parser_failure_is_sanitized(exit_code, tmp_path, monkeypatch, caplog, capfd):
    script = tmp_path / "broken_parser.py"
    script.write_text(
        "import sys\n"
        "sys.stdin.buffer.read()\n"
        "print('PRIVATE_PDF_CONTENT_NEVER_LOG')\n"
        "print('PRIVATE_PDF_CONTENT_NEVER_LOG', file=sys.stderr)\n"
        f"sys.exit({exit_code})\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(upload_validation, "_PARSER_PATH", script)
    with caplog.at_level(logging.INFO), pytest.raises(PdfValidationError) as caught:
        extract_pdf_isolated(b"%PDF-PRIVATE_PDF_CONTENT_NEVER_LOG", 10, 40000, 8)
    assert caught.value.code == "unavailable"
    assert "result=unavailable" in caplog.text
    assert "PRIVATE_PDF_CONTENT_NEVER_LOG" not in str(caught.value) + str(capfd.readouterr()) + caplog.text


@pytest.mark.parametrize("code,status", [("timeout", 422), ("unavailable", 503)])
def test_validation_failure_does_not_store_pdf_or_job(api, monkeypatch, code, status):
    client, TestSession, _, _ = api

    def reject(*args):
        raise PdfValidationError(code)

    def unexpected_upload(*args, **kwargs):
        pytest.fail("Não deve acessar Storage ou persistir um PDF sem validação")

    monkeypatch.setattr(services, "extract_pdf_isolated", reject)
    monkeypatch.setattr("src.modules.syllabus.router.process_syllabus_upload", unexpected_upload)
    response = client.post("/api/v1/syllabus/upload", data={"offering_id": "70000000-0000-4000-8000-000000000071"}, files={
        "file": ("sintetico.pdf", make_pdf(["Cronograma sintetico"]), "application/pdf")
    })
    assert response.status_code == status
    assert response.json()["detail"] == services.PDF_VALIDATION_MESSAGES[code]
    with TestSession() as session:
        assert session.scalar(select(Syllabus)) is None


def test_health_responds_during_slow_upload(api, monkeypatch):
    _, TestSession, authenticated_user, _ = api
    with TestSession() as session:
        session.add(Profile(id=authenticated_user["value"].id, papel="student", nome_completo="Teste sintetico"))
        session.commit()

    entered, release = threading.Event(), threading.Event()

    def extract(*args):
        entered.set()
        assert release.wait(5), "O teste deve liberar a operação depois da resposta de /health"
        return [{"pagina": 1, "texto": "Cronograma sintetico"}]

    monkeypatch.setattr(services, "extract_pdf_isolated", extract)

    async def scenario():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="http://test") as client:
            started = time.monotonic()
            upload = asyncio.create_task(client.post("/api/v1/syllabus/upload", data={"offering_id": "70000000-0000-4000-8000-000000000071"}, files={
                "file": ("sintetico.pdf", make_pdf(["Cronograma sintetico"]), "application/pdf")
            }))
            try:
                assert await asyncio.to_thread(entered.wait, 3)
                health = await asyncio.wait_for(client.get("/health"), timeout=1)
                assert health.status_code == 200
                assert time.monotonic() - started < 2
                assert not upload.done(), "O upload deve continuar aguardando a operação lenta"
            finally:
                release.set()
                response = await upload
            assert response.status_code == 202

    asyncio.run(scenario())


def test_two_preparations_take_turns_at_the_parser(monkeypatch):
    first_started = threading.Event()
    second_waiting = threading.Event()
    second_started = threading.Event()
    release_first = threading.Event()
    pages = [{"pagina": 1, "texto": "Cronograma sintético"}]

    def extract(content, *_):
        if content == b"first":
            first_started.set()
            assert release_first.wait(3)
        else:
            second_started.set()
        return pages

    def prepare_second():
        second_waiting.set()
        return services.prepare_pdf(b"second")

    monkeypatch.setattr(services, "extract_pdf_isolated", extract)
    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(services.prepare_pdf, b"first")
        try:
            assert first_started.wait(2)
            second = pool.submit(prepare_second)
            assert second_waiting.wait(2)
            assert not second_started.wait(0.2)
        finally:
            release_first.set()
        assert first.result(timeout=2) == pages
        assert second.result(timeout=2) == pages
