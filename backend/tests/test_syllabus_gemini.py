import json

import httpx
import pytest

from src.modules.syllabus.extraction import TextPage
from src.modules.syllabus.gemini import (
    GeminiProvider,
    _detail_reason_tag,
    _error_reason,
    _extract_candidate_text,
    generation_schema,
)
from src.modules.syllabus.processing_config import ProcessingConfig, ProcessingError


def test_generation_schema_removes_provider_incompatible_keywords():
    schema = generation_schema()
    dumped = json.dumps(schema)
    for forbidden in ('"title"', '"minLength"', '"maxLength"', '"format"', '"minItems"'):
        assert forbidden not in dumped


def test_error_reason_extracts_tags_from_details_messages_and_status():
    assert _detail_reason_tag({"details": [{"reason": "API_KEY_INVALID!"}]}) == "api_key_invalid"
    assert _detail_reason_tag({"details": [{"reason": "---"}]}) == ""

    assert _error_reason(httpx.Response(500, content=b"not-json")) == "http_500"
    assert _error_reason(httpx.Response(400, json={"error": "plain"})) == "http_400"
    assert (
        _error_reason(
            httpx.Response(
                403,
                json=[{"error": {"details": [{"reason": "QUOTA_EXCEEDED"}]}}],
            )
        )
        == "http_403_quota_exceeded"
    )
    assert (
        _error_reason(httpx.Response(400, json={"error": {"message": "Invalid schema supplied"}}))
        == "http_400_schema"
    )
    assert (
        _error_reason(httpx.Response(503, json={"error": {"message": "unmapped", "status": "UNAVAILABLE"}}))
        == "http_503_unavailable"
    )
    assert _error_reason(httpx.Response(400, json={"error": {"message": "unmapped"}})) == "http_400"


def test_extract_candidate_text_handles_blocks_finish_reasons_and_control_chars():
    with pytest.raises(ProcessingError) as exc:
        _extract_candidate_text({"promptFeedback": {"blockReason": "SAFETY"}})
    assert exc.value.reason == "blocked_safety"

    with pytest.raises(ProcessingError) as exc:
        _extract_candidate_text({"candidates": []})
    assert exc.value.reason == "empty_parts"

    with pytest.raises(ProcessingError) as exc:
        _extract_candidate_text({"candidates": [{"finishReason": "MAX_TOKENS", "content": {"parts": []}}]})
    assert exc.value.reason == "finish_max_tokens"

    with pytest.raises(ProcessingError) as exc:
        _extract_candidate_text({"candidates": [{}]})
    assert exc.value.reason == "empty_parts"

    cleaned = _extract_candidate_text(
        {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {"text": '{"disciplina":\x00 '},
                            {"text": '"Cálculo\x07", "candidatos": []}'},
                        ]
                    }
                }
            ]
        }
    )
    assert cleaned == '{"disciplina": "Cálculo", "candidatos": []}'


def _make_provider(handler, **config_overrides) -> GeminiProvider:
    defaults = {"api_key": "test-key", "provider_terms_ready": True}
    defaults.update(config_overrides)
    return GeminiProvider(ProcessingConfig(**defaults), transport=httpx.MockTransport(handler))


def test_gemini_provider_validates_credentials_payload_and_response_paths():
    sample_pages = [TextPage(1, "Prova 1 10/11/2026")]
    missing_terms = GeminiProvider(ProcessingConfig(api_key="test-key", provider_terms_ready=False))
    with pytest.raises(ProcessingError) as exc:
        missing_terms.extract(sample_pages)
    assert exc.value.reason == "missing_terms"

    missing_key = GeminiProvider(ProcessingConfig(api_key="", provider_terms_ready=True))
    with pytest.raises(ProcessingError) as exc:
        missing_key.extract(sample_pages)
    assert exc.value.reason == "missing_api_key"

    oversized = _make_provider(lambda req: httpx.Response(200), max_text_bytes=1)
    huge_pages = [TextPage(1, "x" * 20000)]
    with pytest.raises(ProcessingError) as exc:
        oversized.extract(huge_pages)
    assert exc.value.code == "limite_paginas"
    assert exc.value.reason == "payload_too_large"

    ok_provider = _make_provider(
        lambda req: httpx.Response(
            200,
            json={"candidates": [{"content": {"parts": [{"text": '{"candidatos": []}'}]}}]},
        )
    )
    assert ok_provider.extract(sample_pages) == '{"candidatos": []}'


@pytest.mark.parametrize(
    ("status_code", "expected_retryable", "expected_rate_limited"),
    [
        (429, True, True),
        (503, True, False),
        (400, False, False),
    ],
)
def test_gemini_provider_maps_http_status_failures(status_code, expected_retryable, expected_rate_limited):
    provider = _make_provider(
        lambda req: httpx.Response(status_code, json={"error": {"message": "Quota problem"}})
    )
    sample_pages = [TextPage(1, "Prova 1 10/11/2026")]
    with pytest.raises(ProcessingError) as exc:
        provider.extract(sample_pages)
    assert exc.value.code == "falha_ia"
    assert exc.value.retryable is expected_retryable
    assert exc.value.rate_limited is expected_rate_limited
    assert exc.value.reason == f"http_{status_code}_quota"


def test_gemini_provider_handles_oversized_response_timeouts_and_parse_errors(monkeypatch):
    pages = [TextPage(1, "Texto")]
    huge = _make_provider(lambda req: httpx.Response(200, content=b"x" * 256001))
    with pytest.raises(ProcessingError) as exc:
        huge.extract(pages)
    assert exc.value.reason == "response_too_large"

    def raise_timeout(req):
        raise httpx.ReadTimeout("timed out")

    timeout_provider = _make_provider(raise_timeout)
    with pytest.raises(ProcessingError) as exc:
        timeout_provider.extract(pages)
    assert exc.value.code == "tempo_esgotado"
    assert exc.value.retryable is True

    def raise_connect(req):
        raise httpx.ConnectError("connection lost")

    connect_provider = _make_provider(raise_connect)
    with pytest.raises(ProcessingError) as exc:
        connect_provider.extract(pages)
    assert exc.value.code == "falha_ia"
    assert exc.value.retryable is True
    assert exc.value.reason == "request_error"

    bad_json = _make_provider(lambda req: httpx.Response(200, content=b"{not-json"))
    with pytest.raises(ProcessingError) as exc:
        bad_json.extract(pages)
    assert exc.value.reason == "response_parse_error"

    clocks = iter([10.0, 40.0])
    monkeypatch.setattr("src.modules.syllabus.gemini.time.monotonic", lambda: next(clocks))
    slow_ok = _make_provider(lambda req: httpx.Response(200, json={"candidates": []}), timeout_seconds=5.0)
    with pytest.raises(ProcessingError) as exc:
        slow_ok.extract(pages)
    assert exc.value.code == "tempo_esgotado"
