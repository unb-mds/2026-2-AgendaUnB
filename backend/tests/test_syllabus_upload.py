import asyncio
import io
from datetime import datetime, timedelta, timezone
from unittest.mock import create_autospec
from uuid import UUID, uuid4

import httpx
import pypdf
import pytest

pytestmark = pytest.mark.usefixtures("published_offering")
from fastapi import HTTPException, UploadFile
from starlette.datastructures import Headers
from sqlalchemy import select

from src.database.models import Profile, Syllabus
from src.main import app
from src.middlewares.auth import CurrentUser, get_current_user
from src.modules.syllabus.schemas import SyllabusUploadResponse
from src.modules.syllabus.services import validate_pdf_file
from src.services.storage import SupabaseStorageService, get_storage_service


def test_upload_response_never_serializes_legacy_storage_path():
    row = Syllabus(
        id=uuid4(),
        user_id=uuid4(),
        file_name="plano.pdf",
        file_path="syllabus_files/arquivo-legado.pdf",
        file_type="pdf",
        status="pendente",
        created_at=datetime.now(timezone.utc),
    )
    assert SyllabusUploadResponse.model_validate(row).model_dump(by_alias=True)["filePath"] is None


@pytest.fixture(autouse=True)
def storage_mock(api, monkeypatch):
    """Keep API tests independent of real Storage credentials and network access."""
    storage = create_autospec(SupabaseStorageService, instance=True)
    storage.upload_file.side_effect = lambda path, content, content_type: f"syllabus_files/{path}"
    monkeypatch.setitem(app.dependency_overrides, get_storage_service, lambda: storage)
    return storage


BASE_VALID_PDF = b"""%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj << /Length 55 >> stream
BT
/F1 12 Tf
100 700 Td
(Plano de Ensino MDS 2026-2) Tj
ET
endstream endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000244 00000 n 
0000000350 00000 n 
trailer << /Size 6 /Root 1 0 R >>
startxref
432
%%EOF"""


def make_valid_pdf_bytes(pages: int = 1) -> bytes:
    if pages == 1:
        return BASE_VALID_PDF
    reader = pypdf.PdfReader(io.BytesIO(BASE_VALID_PDF))
    writer = pypdf.PdfWriter()
    for _ in range(pages):
        writer.add_page(reader.pages[0])
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def make_blank_pdf_bytes() -> bytes:
    writer = pypdf.PdfWriter()
    writer.add_blank_page(width=100, height=100)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def make_encrypted_pdf_bytes(password: str) -> bytes:
    writer = pypdf.PdfWriter()
    writer.add_blank_page(width=100, height=100)
    writer.encrypt(password)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def test_upload_syllabus_success(api, storage_mock):
    client, TestSession, authenticated_user, _ = api
    user_id = authenticated_user["value"].id

    with TestSession() as session:
        session.add(Profile(id=user_id, papel="student", nome_completo="Aluno Teste"))
        session.commit()

    pdf_bytes = make_valid_pdf_bytes(pages=1)
    files = {
        "file": ("plano_de_ensino.pdf", io.BytesIO(pdf_bytes), "application/pdf")
    }
    data = {
        "disciplina": "Métodos de Desenvolvimento de Software",
        "turma": "01",
        "ano": "2026",
        "semestre": "2",
    }

    response = client.post("/api/v1/syllabus/upload", files=files, data={**(data), "offering_id": "70000000-0000-4000-8000-000000000071"})

    assert response.status_code == 202
    body = response.json()
    assert "id" in body
    assert body["status"] == "pendente"
    assert body["fileName"] == "plano_de_ensino.pdf"
    assert body["filePath"] is None
    assert body["authorizationRequired"] is True
    assert body["fileType"] == "pdf"
    assert body["fileSize"] == len(pdf_bytes)
    assert (body["ano"], body["semestre"]) == (2026, 2)
    storage_mock.upload_file.assert_not_called()

    # Verifica no banco se o registro foi salvo com status 'pendente'
    with TestSession() as session:
        record = session.scalar(select(Syllabus).where(Syllabus.id == UUID(body["id"])))
        assert record is not None
        assert record.user_id == user_id
        assert record.status == "pendente"
        assert record.file_name == "plano_de_ensino.pdf"
        assert record.disciplina == "Métodos de Desenvolvimento de Software"
        assert record.turma == "01"
        assert (record.ano, record.semestre) == (2026, 2)

    detail = client.get(f"/api/v1/syllabus/{body['id']}").json()
    assert (detail["ano"], detail["semestre"]) == (2026, 2)
    history = client.get("/api/v1/syllabus").json()["items"]
    assert (history[0]["ano"], history[0]["semestre"]) == (2026, 2)


@pytest.mark.parametrize("period", [{"ano": "1999"}, {"semestre": "3"}])
def test_upload_syllabus_rejects_invalid_period(api, storage_mock, period):
    client, *_ = api
    response = client.post(
        "/api/v1/syllabus/upload",
        files={"file": ("plano.pdf", io.BytesIO(make_valid_pdf_bytes()), "application/pdf")},
        data={**(period), "offering_id": "70000000-0000-4000-8000-000000000071"},
    )
    assert response.status_code == 422
    storage_mock.upload_file.assert_not_called()


def test_upload_syllabus_limits_body_before_storage(api, storage_mock):
    client, _, _, _ = api
    oversized = make_valid_pdf_bytes() + b"x" * (10 * 1024 * 1024 + 65 * 1024)
    response = client.post(
        "/api/v1/syllabus/upload", data={"offering_id": "70000000-0000-4000-8000-000000000071"},
        files={"file": ("plano.pdf", io.BytesIO(oversized), "application/pdf")},
        headers={"content-length": "1"},
    )
    assert response.status_code == 413
    storage_mock.upload_file.assert_not_called()


def test_upload_syllabus_quota_is_ten_in_five_days(api, storage_mock):
    client, sessions, authenticated_user, _ = api
    user_id = authenticated_user["value"].id
    with sessions() as db:
        db.add(Profile(id=user_id, papel="student", nome_completo="Aluno Teste"))
        db.add(Syllabus(
            user_id=user_id, file_name="antigo.pdf", file_path=f"syllabus_files/{user_id}/antigo.pdf",
            status="pendente", created_at=datetime.now(timezone.utc) - timedelta(days=6),
        ))
        db.commit()

    for _ in range(10):
        response = client.post("/api/v1/syllabus/upload", data={"offering_id": "70000000-0000-4000-8000-000000000071"}, files={
            "file": ("plano.pdf", io.BytesIO(make_valid_pdf_bytes()), "application/pdf")
        })
        assert response.status_code == 202, response.json().get("detail")
    response = client.post("/api/v1/syllabus/upload", data={"offering_id": "70000000-0000-4000-8000-000000000071"}, files={
        "file": ("plano.pdf", io.BytesIO(make_valid_pdf_bytes()), "application/pdf")
    })
    assert response.status_code == 429
    storage_mock.upload_file.assert_not_called()


@pytest.mark.parametrize(("app_metadata", "expected_status"), [
    ({"syllabus_upload_quota_exempt": True}, 202),
    ({"syllabus_upload_quota_exempt": "true"}, 429),
    ({}, 429),
])
def test_syllabus_quota_exemption_requires_admin_metadata(
    api, published_offering, monkeypatch, app_metadata, expected_status,
):
    client, sessions, authenticated_user, _ = api
    user_id = authenticated_user["value"].id
    with sessions() as db:
        db.add(Profile(id=user_id, papel="student"))
        db.add_all([
            Syllabus(user_id=user_id, file_name="plano.pdf", status="pendente",
                     created_at=datetime.now(timezone.utc))
            for _ in range(10)
        ])
        db.commit()

    monkeypatch.delitem(app.dependency_overrides, get_current_user)
    monkeypatch.setenv("SUPABASE_URL", "http://supabase.test")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "test-key")
    monkeypatch.setattr("src.middlewares.auth.httpx.get", lambda *args, **kwargs: httpx.Response(200, json={
        "id": str(user_id),
        "email": "aluno@example.com",
        "email_confirmed_at": "2026-11-01T00:00:00Z",
        "app_metadata": app_metadata,
        "user_metadata": {"syllabus_upload_quota_exempt": True},
    }))

    headers = {"Authorization": "Bearer test-token"}
    pdf = client.post("/api/v1/syllabus/upload", headers=headers,
                      data={"offering_id": published_offering},
                      files={"file": ("plano.pdf", make_valid_pdf_bytes(), "application/pdf")})
    plain_text = client.post("/api/v1/syllabus/text", headers=headers, json={
        "offering_id": published_offering,
        "text": "Plano de ensino com cronograma. Prova escrita em 25/11/2026 às 14:00.",
    })
    assert pdf.status_code == plain_text.status_code == expected_status


def test_upload_syllabus_unauthenticated(api):
    client, _, _, _ = api

    def reject_auth():
        raise HTTPException(status_code=401, detail="Autenticação necessária")

    app.dependency_overrides[get_current_user] = reject_auth

    pdf_bytes = make_valid_pdf_bytes()
    files = {"file": ("plano.pdf", io.BytesIO(pdf_bytes), "application/pdf")}

    response = client.post("/api/v1/syllabus/upload", data={"offering_id": "70000000-0000-4000-8000-000000000071"}, files=files)
    assert response.status_code == 401


def test_upload_syllabus_invalid_extension(api):
    client, _, _, _ = api

    files = {"file": ("plano.docx", io.BytesIO(b"conteudo"), "application/pdf")}
    response = client.post("/api/v1/syllabus/upload", data={"offering_id": "70000000-0000-4000-8000-000000000071"}, files=files)

    assert response.status_code == 400
    assert "Extensão de arquivo inválida" in response.json()["detail"]


def test_upload_syllabus_invalid_mime_type(api):
    client, _, _, _ = api

    files = {"file": ("plano.pdf", io.BytesIO(b"conteudo"), "text/plain")}
    response = client.post("/api/v1/syllabus/upload", data={"offering_id": "70000000-0000-4000-8000-000000000071"}, files=files)

    assert response.status_code == 400
    assert "MIME Type inválido" in response.json()["detail"]


def test_upload_syllabus_empty_file(api):
    client, _, _, _ = api

    files = {"file": ("plano.pdf", io.BytesIO(b""), "application/pdf")}
    response = client.post("/api/v1/syllabus/upload", data={"offering_id": "70000000-0000-4000-8000-000000000071"}, files=files)

    assert response.status_code == 400
    assert "vazio" in response.json()["detail"]


def test_upload_syllabus_invalid_magic_bytes(api):
    client, _, _, _ = api

    files = {"file": ("plano.pdf", io.BytesIO(b"NOT_A_PDF_STREAM_12345"), "application/pdf")}
    response = client.post("/api/v1/syllabus/upload", data={"offering_id": "70000000-0000-4000-8000-000000000071"}, files=files)

    assert response.status_code == 400
    assert "Assinatura de arquivo inválida" in response.json()["detail"]


def test_upload_syllabus_corrupted_pdf(api):
    client, _, _, _ = api

    files = {"file": ("plano.pdf", io.BytesIO(b"%PDF-corrupted-broken-content-XYZ"), "application/pdf")}
    response = client.post("/api/v1/syllabus/upload", data={"offering_id": "70000000-0000-4000-8000-000000000071"}, files=files)

    assert response.status_code == 400
    assert "corrompido ou malformado" in response.json()["detail"]


@pytest.mark.parametrize("password", ["segredo123", ""])
def test_upload_syllabus_encrypted_pdf(api, password):
    client, _, _, _ = api

    pdf_bytes = make_encrypted_pdf_bytes(password)
    files = {"file": ("plano.pdf", io.BytesIO(pdf_bytes), "application/pdf")}
    response = client.post("/api/v1/syllabus/upload", data={"offering_id": "70000000-0000-4000-8000-000000000071"}, files=files)

    assert response.status_code == 400
    assert "protegido por senha" in response.json()["detail"]


def test_upload_syllabus_without_selectable_text(api):
    client, _, _, _ = api

    pdf_bytes = make_blank_pdf_bytes()
    files = {"file": ("plano.pdf", io.BytesIO(pdf_bytes), "application/pdf")}
    response = client.post("/api/v1/syllabus/upload", data={"offering_id": "70000000-0000-4000-8000-000000000071"}, files=files)

    assert response.status_code == 400
    assert "texto selecionável legível" in response.json()["detail"]


def test_upload_syllabus_exceeds_max_pages(api):
    client, _, _, _ = api

    pdf_bytes = make_valid_pdf_bytes(pages=11)
    files = {"file": ("plano.pdf", io.BytesIO(pdf_bytes), "application/pdf")}
    response = client.post("/api/v1/syllabus/upload", data={"offering_id": "70000000-0000-4000-8000-000000000071"}, files=files)

    assert response.status_code == 400
    assert "ultrapassando o limite máximo" in response.json()["detail"]


def test_upload_syllabus_payload_too_large(api, monkeypatch):
    client, _, _, _ = api
    monkeypatch.setattr("src.modules.syllabus.services.MAX_FILE_SIZE_BYTES", 50)

    pdf_bytes = make_valid_pdf_bytes()
    files = {"file": ("plano.pdf", io.BytesIO(pdf_bytes), "application/pdf")}
    response = client.post("/api/v1/syllabus/upload", data={"offering_id": "70000000-0000-4000-8000-000000000071"}, files=files)

    assert response.status_code == 413
    assert "excede o limite máximo permitido" in response.json()["detail"]


def test_oversized_upload_reads_only_limit_plus_one(monkeypatch):
    monkeypatch.setattr("src.modules.syllabus.services.MAX_FILE_SIZE_BYTES", 50)

    class BoundedFile(io.BytesIO):
        def read(self, size=-1):
            assert size == 51, "O upload não deve carregar o arquivo inteiro antes de rejeitá-lo"
            return super().read(size)

    stream = BoundedFile(b"%PDF-" + b"x" * 100_000)
    upload = UploadFile(stream, filename="plano.pdf", headers=Headers({"content-type": "application/pdf"}))

    def _validate():
        return asyncio.run(validate_pdf_file(upload))

    with pytest.raises(HTTPException) as caught:
        _validate()
    assert caught.value.status_code == 413
    assert stream.tell() == 51


def test_upload_accepts_pdf_at_exact_size_limit(monkeypatch):
    monkeypatch.setattr("src.modules.syllabus.services.MAX_FILE_SIZE_BYTES", len(BASE_VALID_PDF))
    upload = UploadFile(io.BytesIO(BASE_VALID_PDF), filename="plano.pdf",
                        headers=Headers({"content-type": "application/pdf"}))
    assert asyncio.run(validate_pdf_file(upload)) == BASE_VALID_PDF


def test_upload_syllabus_does_not_depend_on_storage(api):
    client, _, authenticated_user, _ = api

    class FailingStorage(SupabaseStorageService):
        def upload_file(self, *args, **kwargs):
            raise HTTPException(
                status_code=502,
                detail="Erro ao salvar arquivo no bucket de armazenamento.",
            )

    app.dependency_overrides[get_storage_service] = lambda: FailingStorage()

    pdf_bytes = make_valid_pdf_bytes()
    files = {"file": ("plano.pdf", io.BytesIO(pdf_bytes), "application/pdf")}

    response = client.post("/api/v1/syllabus/upload", data={"offering_id": "70000000-0000-4000-8000-000000000071"}, files=files)
    assert response.status_code == 202
    assert response.json()["filePath"] is None

    app.dependency_overrides.pop(get_storage_service, None)


def test_preparation_db_failure_does_not_touch_storage(api, monkeypatch):
    client, _, authenticated_user, _ = api

    deleted_paths = []

    class MockStorage(SupabaseStorageService):
        def upload_file(self, path, content, *args, **kwargs):
            return f"syllabus_files/{path}"

        def delete_file(self, path, *args, **kwargs):
            deleted_paths.append(path)
            return True

    app.dependency_overrides[get_storage_service] = lambda: MockStorage()

    # Simular erro na transação do banco forçando exceção
    def failing_commit(*args, **kwargs):
        raise RuntimeError("DB Commit Failure")

    pdf_bytes = make_valid_pdf_bytes()
    files = {"file": ("plano.pdf", io.BytesIO(pdf_bytes), "application/pdf")}

    # Patch session commit
    monkeypatch.setattr("sqlalchemy.orm.Session.commit", failing_commit)

    response = client.post("/api/v1/syllabus/upload", data={"offering_id": "70000000-0000-4000-8000-000000000071"}, files=files)
    assert response.status_code == 503
    assert "Falha ao registrar o envio do plano de ensino" in response.json()["detail"]

    # O PDF nunca foi enviado: não há objeto no Storage para compensar.
    assert deleted_paths == []

    app.dependency_overrides.pop(get_storage_service, None)


def test_get_syllabus_status(api):
    client, TestSession, authenticated_user, _ = api
    user_id = authenticated_user["value"].id

    with TestSession() as session:
        session.add(Profile(id=user_id, papel="student", nome_completo="Aluno Teste"))
        syllabus = Syllabus(
            id=uuid4(),
            user_id=user_id,
            file_name="plano.pdf",
            file_path=f"syllabus_files/{user_id}/plano.pdf",
            file_size=1024,
            file_type="pdf",
            status="pendente",
            disciplina="Cálculo 1",
            turma="A",
        )
        session.add(syllabus)
        session.commit()
        syllabus_id = syllabus.id

    response = client.get(f"/api/v1/syllabus/{syllabus_id}")
    assert response.status_code == 200
    body = response.json()
    assert body["id"] == str(syllabus_id)
    assert body["status"] == "pendente"
    assert body["fileName"] == "plano.pdf"
    assert body["filePath"] is None
    assert body["disciplina"] == "Cálculo 1"


def test_get_syllabus_status_forbidden_for_other_user(api):
    client, TestSession, authenticated_user, _ = api
    other_user_id = uuid4()

    with TestSession() as session:
        syllabus = Syllabus(
            id=uuid4(),
            user_id=other_user_id,
            file_name="plano_outro_usuario.pdf",
            file_path=f"syllabus_files/{other_user_id}/plano.pdf",
            file_size=1024,
            file_type="pdf",
            status="pendente",
        )
        session.add(syllabus)
        session.commit()
        syllabus_id = syllabus.id

    # O usuário logado atual tenta acessar o plano de outro usuário
    response = client.get(f"/api/v1/syllabus/{syllabus_id}")
    assert response.status_code == 404


def test_list_syllabus_owned_paginated_and_stable(api):
    from datetime import datetime, timezone

    client, TestSession, authenticated_user, _ = api
    owner = authenticated_user["value"].id
    other = uuid4()
    created_at = datetime(2026, 10, 31, tzinfo=timezone.utc)
    ids = [UUID(int=value) for value in (1, 2, 3)]
    with TestSession() as session:
        session.add_all([Profile(id=owner, papel="student"), Profile(id=other, papel="student")])
        session.add_all([
            Syllabus(id=id, user_id=owner, file_name=f"{id}.pdf", file_path=f"syllabus_files/{owner}/{id}.pdf", created_at=created_at)
            for id in ids
        ])
        session.add(Syllabus(user_id=other, file_name="private.pdf", file_path=f"syllabus_files/{other}/private.pdf"))
        session.commit()
    response = client.get("/api/v1/syllabus?limit=2&offset=0")
    assert response.status_code == 200
    assert response.json()["total"] == 3
    assert [item["id"] for item in response.json()["items"]] == [str(ids[2]), str(ids[1])]
    assert all(item["userId"] == str(owner) for item in response.json()["items"])
    assert all(item["filePath"] is None for item in response.json()["items"])
    second = client.get("/api/v1/syllabus?limit=2&offset=2").json()
    assert second["total"] == 3
    assert [item["id"] for item in second["items"]] == [str(ids[0])]
    assert client.get("/api/v1/syllabus?offset=20").json() == {
        "items": [], "total": 3, "limit": 20, "offset": 20,
    }


def test_legacy_plan_without_upload_metadata_is_readable(api):
    client, TestSession, authenticated_user, _ = api
    owner = authenticated_user["value"].id
    with TestSession() as session:
        session.add(Profile(id=owner, papel="professor"))
        plan = Syllabus(user_id=owner, professor_id=owner, turma="01", status="concluido")
        session.add(plan)
        session.flush()
        plan_id = plan.id
        session.commit()

    for path in ("/api/v1/syllabus", f"/api/v1/syllabus/{plan_id}"):
        response = client.get(path)
        assert response.status_code == 200
        body = response.json()
        plan = body["items"][0] if "items" in body else body
        assert plan["id"] == str(plan_id)
        assert plan["fileName"] is None
        assert plan["filePath"] is None
        assert plan["authorizationRequired"] is False


@pytest.mark.parametrize("query", ["limit=0", "limit=101", "offset=-1", "limit=invalid"])
def test_list_syllabus_validates_pagination(api, query):
    client, *_ = api
    assert client.get(f"/api/v1/syllabus?{query}").status_code == 422


def test_list_syllabus_empty_and_unauthenticated(api):
    client, *_ = api
    assert client.get("/api/v1/syllabus").json() == {
        "items": [], "total": 0, "limit": 20, "offset": 0,
    }
    app.dependency_overrides.pop(get_current_user)
    assert client.get("/api/v1/syllabus").status_code == 401
