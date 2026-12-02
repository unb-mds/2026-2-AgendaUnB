import logging
import math
import os
from threading import Lock
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

from fastapi import HTTPException, UploadFile
from sqlalchemy import func, select, text as sql_text
from sqlalchemy.orm import Session

from src.database.models import Syllabus
from src.modules.classes.services import followed_available_offering
from src.modules.syllabus.preparation import MAX_TEXT_BYTES, checked_pages, prepare_pages
from src.modules.syllabus.upload_validation import PdfValidationError, extract_pdf_isolated

logger = logging.getLogger("agenda_unb.syllabus")

# Limite padrão de 10 MB (alinhado ao bucket privado do Supabase e Sprint 06 DoD)
MAX_FILE_SIZE_BYTES = min(int(os.getenv("MAX_UPLOAD_SIZE_BYTES", str(10 * 1024 * 1024))), 10 * 1024 * 1024)
MAX_PDF_PAGES = min(int(os.getenv("MAX_PDF_PAGES", "10")), 10)
UPLOAD_VALIDATION_TIMEOUT_SECONDS = float(os.getenv("SYLLABUS_UPLOAD_VALIDATION_TIMEOUT_SECONDS", "8"))
if not math.isfinite(UPLOAD_VALIDATION_TIMEOUT_SECONDS) or not 0 < UPLOAD_VALIDATION_TIMEOUT_SECONDS <= 30:
    raise ValueError("SYLLABUS_UPLOAD_VALIDATION_TIMEOUT_SECONDS deve estar entre 0 e 30 segundos")

# Evita que os subprocessos disputem a mesma CPU fracionária. O middleware
# limita quantos uploads podem aguardar, e o prazo do parser começa após a espera.
_PDF_PREPARATION_SLOT = Lock()

PDF_VALIDATION_MESSAGES = {
    "malformed": "Arquivo PDF corrompido ou malformado. Verifique o arquivo ou realize o cadastro manual.",
    "encrypted": "O arquivo PDF está protegido por senha. Envie uma versão sem proteção ou realize o cadastro manual.",
    "empty": "O arquivo PDF não possui páginas válidas.",
    "pages": f"O arquivo PDF está ultrapassando o limite máximo de {MAX_PDF_PAGES} páginas. Reduza o documento ou adicione os eventos manualmente.",
    "no_text": "O arquivo PDF não possui texto selecionável legível (documento escaneado ou imagem). Envie um documento com texto selecionável ou cadastre os eventos manualmente.",
    "text_limit": "O texto extraído do PDF ultrapassa o limite de 40.000 bytes. Use Colar texto para enviar apenas o trecho relevante ou organize manualmente.",
    "timeout": "A preparação do PDF excedeu o prazo. Use Colar texto para enviar o trecho relevante ou organize manualmente.",
    "unavailable": "A preparação do PDF está indisponível no momento. Tente novamente mais tarde.",
}



async def validate_pdf_file(file: UploadFile) -> bytes:
    """
    Executa validação rigorosa de extensão, MIME Type, tamanho de payload,
    e assinatura binária antes de encaminhar o PDF para o parser.
    """
    filename = file.filename or ""

    # 1. Validação estrita de extensão
    if not filename.lower().endswith(".pdf"):
        raise HTTPException(
            status_code=400,
            detail="Extensão de arquivo inválida. Apenas arquivos com extensão .pdf são aceitos.",
        )

    # 2. Validação estrita de MIME type informado
    if file.content_type not in ("application/pdf", "application/x-pdf"):
        raise HTTPException(
            status_code=400,
            detail="MIME Type inválido. O arquivo enviado deve ser do tipo application/pdf.",
        )

    # 3. Leitura limitada antes da validação de tamanho de payload
    try:
        content = await file.read(MAX_FILE_SIZE_BYTES + 1)
    except Exception as exc:
        raise HTTPException(
            status_code=400,
            detail="Não foi possível ler o arquivo enviado.",
        ) from exc

    if len(content) == 0:
        raise HTTPException(
            status_code=400,
            detail="O arquivo enviado está vazio.",
        )

    if len(content) > MAX_FILE_SIZE_BYTES:
        max_mb = MAX_FILE_SIZE_BYTES // (1024 * 1024)
        raise HTTPException(
            status_code=413,
            detail=f"O tamanho do arquivo excede o limite máximo permitido de {max_mb}MB.",
        )

    # 4. Validação da assinatura mágica do arquivo (%PDF-)
    if not content.startswith(b"%PDF-"):
        raise HTTPException(
            status_code=400,
            detail="Assinatura de arquivo inválida. O arquivo enviado não é um PDF legítimo.",
        )

    return content


def prepare_pdf(content: bytes) -> list[dict]:
    try:
        with _PDF_PREPARATION_SLOT:
            pages = extract_pdf_isolated(
                content, MAX_PDF_PAGES, MAX_TEXT_BYTES, UPLOAD_VALIDATION_TIMEOUT_SECONDS
            )
    except PdfValidationError as exc:
        status_code = {"timeout": 422, "unavailable": 503}.get(exc.code, 400)
        raise HTTPException(status_code=status_code, detail=PDF_VALIDATION_MESSAGES[exc.code]) from None

    return checked_pages(pages)


def process_syllabus_upload(
    user_id: UUID,
    filename: str,
    file_size: int,
    db: Session,
    pages: list[dict],
    preparation_duration_ms: int = 0,
    file_type: str = "pdf",
    disciplina: str | None = None,
    turma: str | None = None,
    ano: int | None = None,
    semestre: int | None = None,
    offering_id: UUID | None = None,
    *,
    upload_quota_exempt: bool = False,
) -> Syllabus:
    """
    Registra somente texto minimizado privado, aguardando autorização.
    O PDF original nunca é enviado ao Storage ou ao provedor.
    """
    pages, redacted_count = prepare_pages(pages)

    if offering_id is not None:
        # Recheck after extraction; serialize persistence with removal of the follow.
        followed_available_offering(db, offering_id, user_id, lock=True)
    if not upload_quota_exempt:
        # Serialize the quota check and insert across API workers.
        if db.bind.dialect.name == "postgresql":
            db.execute(sql_text("SELECT pg_advisory_xact_lock(hashtextextended(:user_id, 0))"),
                       {"user_id": str(user_id)})
        cutoff = datetime.now(timezone.utc) - timedelta(days=5)
        recent_uploads = db.scalar(
            select(func.count()).select_from(Syllabus).where(
                Syllabus.user_id == user_id, Syllabus.created_at >= cutoff
            )
        )
        if recent_uploads >= 10:
            raise HTTPException(status_code=429, detail="Limite de 10 planos enviados em 5 dias. Tente novamente mais tarde.")

    syllabus_id = uuid4()
    syllabus_record = Syllabus(
        id=syllabus_id,
        offering_id=offering_id,
        user_id=user_id,
        file_name=filename,
        file_path=None,
        arquivo_url=None,
        file_size=file_size,
        file_type=file_type,
        prepared_pages=pages,
        preparation_duration_ms=preparation_duration_ms,
        redacted_count=redacted_count,
        status="pendente",
        extracted_events_count=0,
        error_message=None,
        disciplina=disciplina,
        turma=turma,
        ano=ano,
        semestre=semestre,
    )

    try:
        db.add(syllabus_record)
        db.commit()
        db.refresh(syllabus_record)
    except Exception:
        db.rollback()
        logger.error("Falha ao registrar preparação privada do plano")
        raise HTTPException(
            status_code=503,
            detail="Falha ao registrar o envio do plano de ensino no banco de dados. Operação cancelada.",
        ) from None

    return syllabus_record

