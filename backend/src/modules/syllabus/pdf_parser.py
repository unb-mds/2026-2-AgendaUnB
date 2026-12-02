"""Ponto de entrada do subprocesso que valida e lê o PDF uma única vez."""

import json
import sys
import time
from contextlib import closing

from pypdfium2 import PdfDocument, PdfiumError, raw


def read_pdf(content: bytes, max_pages: int, max_text_bytes: int) -> dict:
    try:
        with PdfDocument(content) as document:
            if raw.FPDF_GetSecurityHandlerRevision(document) != -1:
                return {"error": "encrypted"}
            page_count = len(document)
            if not page_count:
                return {"error": "empty"}
            if page_count > max_pages:
                return {"error": "pages"}

            pages = []
            size = 0
            for number, page in enumerate(document, 1):
                with closing(page), closing(page.get_textpage()) as text_page:
                    value = text_page.get_text_bounded().replace("\r\n", "\n")
                size += len(value.encode("utf-8"))
                if size > max_text_bytes:
                    return {"error": "text_limit"}
                pages.append({"pagina": number, "texto": value})
    except PdfiumError as error:
        if error.err_code in (raw.FPDF_ERR_PASSWORD, raw.FPDF_ERR_SECURITY):
            return {"error": "encrypted"}
        return {"error": "malformed"}

    if not any(page["texto"].strip() for page in pages):
        return {"error": "no_text"}
    return {"pages": pages}


def main(max_pages: int, max_text_bytes: int) -> None:
    ready_at = time.monotonic_ns()
    content = sys.stdin.buffer.read()
    print(json.dumps([ready_at, time.monotonic_ns()]), flush=True)
    result = read_pdf(content, max_pages, max_text_bytes)
    result["read_finished_at"] = time.monotonic_ns()
    print(json.dumps(result))


if __name__ == "__main__":
    main(int(sys.argv[1]), int(sys.argv[2]))
