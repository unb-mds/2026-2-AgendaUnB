"""Leitura de PDF em um subprocesso sem dependências da aplicação HTTP."""

import json
import logging
import os
import subprocess
import sys
import time
from pathlib import Path


logger = logging.getLogger("uvicorn.error.syllabus")
DOCUMENT_ERRORS = {"malformed", "encrypted", "empty", "pages", "no_text", "text_limit"}
_PARSER_PATH = Path(__file__).with_name("pdf_parser.py")


class PdfValidationError(Exception):
    def __init__(self, code: str):
        self.code = code
        super().__init__(code)


def _read_metrics(output: bytes) -> tuple[int, int]:
    ready_at, read_started_at = json.loads(output.partition(b"\n")[0])
    return ready_at, read_started_at


def extract_pdf_isolated(
    content: bytes, max_pages: int, max_text_bytes: int, timeout: float,
) -> list[dict]:
    """O prazo inclui a transferência, a inicialização e a leitura do PDF."""
    command = (sys.executable, "-B", str(_PARSER_PATH), str(max_pages), str(max_text_bytes))
    # O processo de leitura não precisa das credenciais da API.
    env = {"SystemRoot": os.environ["SystemRoot"]} if os.name == "nt" else {}
    started_at = time.monotonic_ns()
    deadline = started_at + round(timeout * 1_000_000_000)
    result_code = "unavailable"
    startup_ms = read_ms = None
    try:
        completed = subprocess.run(
            command, input=content, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            env=env, timeout=timeout, check=True,
        )
        ready_at, read_started_at = _read_metrics(completed.stdout)
        result = json.loads(completed.stdout.partition(b"\n")[2])
        startup_ms = round((ready_at - started_at) / 1_000_000)
        read_ms = round((result["read_finished_at"] - read_started_at) / 1_000_000)
        if result.get("error") in DOCUMENT_ERRORS:
            result_code = result["error"]
            raise PdfValidationError(result_code)
        pages = result["pages"]
        result_code = "ok"
        return pages
    except subprocess.TimeoutExpired as error:
        result_code = "timeout"
        if error.output:
            try:
                ready_at, read_started_at = _read_metrics(error.output)
                startup_ms = round((ready_at - started_at) / 1_000_000)
                read_ms = round(max(0, deadline - read_started_at) / 1_000_000)
            except (ValueError, TypeError):
                pass
        raise PdfValidationError(result_code) from None
    except (OSError, subprocess.CalledProcessError, ValueError, KeyError, TypeError):
        raise PdfValidationError(result_code) from None
    finally:
        logger.info(
            "syllabus_pdf_preparation result=%s size_bytes=%d duration_ms=%d startup_ms=%s read_ms=%s",
            result_code, len(content), round((time.monotonic_ns() - started_at) / 1_000_000),
            startup_ms, read_ms,
        )
