"""Fallback REST OpenAI-compatible com endpoints fixos e modelos gratuitos."""
import json
import re
import time

import httpx

from src.modules.syllabus.gemini import GeminiProvider, SYSTEM_INSTRUCTION
from src.modules.syllabus.extraction import validate_candidates
from src.modules.syllabus.processing_config import ProcessingConfig, ProcessingError

FALLBACK_PROVIDERS = {
    "groq": ("https://api.groq.com/openai/v1/chat/completions", "openai/gpt-oss-120b"),
    "openrouter": ("https://openrouter.ai/api/v1/chat/completions", "openrouter/free"),
    "mistral": ("https://api.mistral.ai/v1/chat/completions", "mistral-small-latest"),
}


_TAG_SANITIZE_RE = re.compile(r"[^a-z0-9_]+")
_MARKDOWN_FENCE_RE = re.compile(r"^\s*```(?:json)?\s*\n?(.*?)\n?\s*```\s*$", re.DOTALL | re.IGNORECASE)


def _fallback_error_reason(response: httpx.Response) -> str:
    base = f"fallback_http_{response.status_code}"
    try:
        payload = json.loads(response.read()[:4096])
    except Exception:
        return base
    err = payload.get("error") if isinstance(payload, dict) else None
    if not isinstance(err, dict):
        return base
    combined = " ".join(
        str(err.get(field) or "")
        for field in ("code", "type", "message")
    ).lower()
    for needle, label in (
        ("api key", "api_key"),
        ("api_key", "api_key"),
        ("authentication", "api_key"),
        ("rate limit", "rate_limit"),
        ("rate_limit", "rate_limit"),
        ("model", "model"),
        ("quota", "quota"),
        ("billing", "billing"),
        ("response_format", "response_format"),
        ("context_length", "context_length"),
    ):
        if needle in combined:
            return f"{base}_{label}"[:40]
    for field in ("code", "type"):
        raw = err.get(field)
        if isinstance(raw, str):
            tag = _TAG_SANITIZE_RE.sub("_", raw.lower()).strip("_")
            if tag:
                return f"{base}_{tag}"[:40]
    return base


class OpenAICompatibleFallbackProvider:
    """Top-level/picklable provider, sem URLs externas configuráveis."""

    def __init__(self, config: ProcessingConfig, *, transport=None):
        if config.fallback_provider not in FALLBACK_PROVIDERS:
            raise ValueError("Provedor de contingência não permitido.")
        endpoint, default_model = FALLBACK_PROVIDERS[config.fallback_provider]
        self.endpoint = endpoint
        self.model = config.fallback_model or default_model
        self.api_key = config.fallback_api_key
        self.provider = config.fallback_provider
        self.terms_ready = config.provider_terms_ready
        self.timeout = config.fallback_timeout_seconds
        self.transport = transport
        self.provider_name = config.fallback_provider
        self.model_name = self.model

    def extract(self, pages):
        if not self.terms_ready:
            raise ProcessingError("falha_ia", reason="missing_terms")
        payload = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": SYSTEM_INSTRUCTION},
                {"role": "user", "content": json.dumps({"paginas": [vars(p) for p in pages]}, ensure_ascii=False)},
            ],
            "temperature": 0,
            "max_tokens": 4096,
            "response_format": {"type": "json_object"},
        }
        started = time.monotonic()
        try:
            with (
                httpx.Client(timeout=self.timeout, follow_redirects=False, transport=self.transport) as client,
                client.stream(
                    "POST",
                    self.endpoint,
                    headers={"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"},
                    content=json.dumps(payload, ensure_ascii=False).encode(),
                ) as response,
            ):
                if response.status_code != 200:
                    status = response.status_code
                    raise ProcessingError("falha_ia", retryable=status == 429 or status >= 500,
                                          rate_limited=status == 429,
                                          reason=_fallback_error_reason(response))
                body = bytearray()
                for chunk in response.iter_bytes():
                    body.extend(chunk)
                    if len(body) > 256000:
                        raise ProcessingError("falha_ia", reason="fallback_response_too_large")
                    if time.monotonic() - started > self.timeout:
                        raise ProcessingError("tempo_esgotado", retryable=True, reason="fallback_timeout")
            data = json.loads(body)
            content = data["choices"][0]["message"]["content"]
            if not isinstance(content, str) or not content.strip():
                raise ValueError("empty response")
            fenced = _MARKDOWN_FENCE_RE.match(content)
            if fenced:
                content = fenced.group(1).strip()
            if not content:
                raise ValueError("empty response")
            return content
        except ProcessingError:
            raise
        except httpx.TimeoutException:
            raise ProcessingError("tempo_esgotado", retryable=True, reason="fallback_timeout") from None
        except httpx.RequestError:
            raise ProcessingError("falha_ia", retryable=True, reason="fallback_request_error") from None
        except (ValueError, KeyError, TypeError, IndexError):
            raise ProcessingError("falha_ia", reason="fallback_invalid_response") from None


class FallbackRoutingProvider:
    """Executa Gemini primeiro e usa fallback apenas em falhas remotas elegíveis."""

    def __init__(self, primary, fallback=None):
        self.primary = primary
        self.fallback = fallback
        self.provider_name = "google"
        self.model_name = getattr(primary, "model_name", "")
        self.deadline = None
        self.fallback_used = False
        self.primary_error_reason = ""
        self.validation_context = {}

    def set_deadline(self, deadline):
        self.deadline = deadline

    def set_validation_context(self, **context):
        self.validation_context = context

    def _should_use_fallback(self, primary_error: ProcessingError) -> bool:
        return (
            self.fallback is not None
            and primary_error.reason not in ("missing_key_or_terms", "missing_terms", "payload_too_large")
            and primary_error.code in ("falha_ia", "tempo_esgotado")
        )

    def _run_fallback(self, pages, primary_error: ProcessingError):
        has_timeout = hasattr(self.fallback, "timeout")
        original_timeout = getattr(self.fallback, "timeout", None)
        if self.deadline is not None:
            remaining = self.deadline - time.monotonic()
            if remaining < 2:
                raise ProcessingError("tempo_esgotado", retryable=True, reason="fallback_budget_exhausted") from None
            if has_timeout and isinstance(original_timeout, (int, float)):
                self.fallback.timeout = min(original_timeout, remaining)
        self.primary_error_reason = primary_error.reason if re.fullmatch(
            r"[a-z0-9_]{1,40}", primary_error.reason or ""
        ) else "remote_failure"
        try:
            result = self.fallback.extract(pages)
            validate_candidates(result, pages, **self.validation_context)
            self.provider_name = getattr(self.fallback, "provider_name", "fallback")
            self.model_name = getattr(self.fallback, "model_name", "")
            self.fallback_used = True
            return result
        except ProcessingError as fallback_error:
            raw_reason = fallback_error.reason or "failed"
            prefixed = raw_reason if raw_reason.startswith("fallback_") else f"fallback_{raw_reason}"
            reason = re.sub(r"[^a-z0-9_]", "_", prefixed.lower()).strip("_")[:40] or "fallback_failed"
            raise ProcessingError(
                fallback_error.code,
                retryable=primary_error.retryable or fallback_error.retryable,
                rate_limited=primary_error.rate_limited or fallback_error.rate_limited,
                reason=reason,
            ) from None
        finally:
            if has_timeout:
                self.fallback.timeout = original_timeout

    def extract(self, pages):
        self.fallback_used = False
        self.primary_error_reason = ""
        try:
            result = self.primary.extract(pages)
            validate_candidates(result, pages, **self.validation_context)
            self.provider_name = "google"
            self.model_name = getattr(self.primary, "model_name", "")
            return result
        except ProcessingError as primary_error:
            if not self._should_use_fallback(primary_error):
                raise
            return self._run_fallback(pages, primary_error)


def build_syllabus_provider(config: ProcessingConfig, *, transport=None):
    """Monta o provedor principal (Gemini) com contingência opcional a custo zero."""
    primary = GeminiProvider(config, transport=transport)
    if config.fallback_provider and config.fallback_api_key:
        fallback = OpenAICompatibleFallbackProvider(config, transport=transport)
        return FallbackRoutingProvider(primary, fallback)
    return primary
