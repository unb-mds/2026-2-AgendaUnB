"""Configuração exclusiva do servidor; nada disto é enviado ao Vite."""
import math
import os
import re
from dataclasses import dataclass, field
from decimal import Decimal


ERROR_MESSAGES = {
    "pdf_invalido": "Não foi possível ler o PDF. Envie outro arquivo.",
    "pdf_protegido": "Envie um PDF sem proteção por senha.",
    "pdf_sem_texto": "O PDF não possui texto selecionável. Use o cadastro manual.",
    "limite_paginas": "O documento ultrapassa os limites de processamento.",
    "falha_ia": "Não foi possível extrair as avaliações. Tente outro arquivo ou use o cadastro manual.",
    "tempo_esgotado": "O processamento excedeu o tempo disponível.",
    "texto_com_dados_pessoais": "Envie o plano novamente para aplicar a preparação atual.",
    "erro_interno": "Não foi possível concluir o processamento. Use o cadastro manual.",
}
FALLBACK_PROVIDER_DEFAULTS = {
    "groq": "openai/gpt-oss-120b",
    "openrouter": "openrouter/free",
    "mistral": "mistral-small-latest",
}
FALLBACK_PROVIDER_ALLOWLIST = {
    "groq": frozenset({"openai/gpt-oss-120b", "openai/gpt-oss-20b"}),
    "mistral": frozenset({"mistral-small-latest"}),
}


class ProcessingError(Exception):
    def __init__(self, code: str, *, retryable: bool = False, rate_limited: bool = False, reason: str = ""):
        self.code = code
        self.retryable = retryable
        self.rate_limited = rate_limited
        self.reason = reason
        super().__init__(ERROR_MESSAGES[code])


@dataclass(frozen=True)
class ProcessingConfig:
    model: str = "gemini-3.5-flash-lite"
    api_key: str = field(default="", repr=False)
    fallback_provider: str = ""
    fallback_api_key: str = field(default="", repr=False)
    fallback_model: str = ""
    fallback_timeout_seconds: float = 15.0
    provider_terms_ready: bool = False
    timeout_seconds: float = 25
    attempt_timeout_seconds: float = 35
    max_attempts: int = 3
    retry_delay_seconds: int = 4
    rate_limit_delay_seconds: int = 65
    min_interval_seconds: float = 4.0
    lease_seconds: int = 90
    max_pages: int = 10
    max_text_bytes: int = 40000
    max_output_tokens: int = 4096
    max_file_cost_usd: Decimal = Decimal("0.12")
    input_usd_per_million: Decimal = Decimal("0.30")
    output_usd_per_million: Decimal = Decimal("2.50")
    reference_year: int | None = None
    reference_subject: str | None = None
    reference_schedule: str | None = None

    def __post_init__(self):
        self._validate_timeouts_and_limits()
        self._validate_budget_and_rates()
        self._validate_fallback()

    def _validate_timeouts_and_limits(self):
        if not (math.isfinite(self.timeout_seconds) and 0 < self.timeout_seconds <= 45 and 1 <= self.max_attempts <= 5):
            raise ValueError("Timeout deve estar em (0, 45] e tentativas entre 1 e 5.")
        if not (math.isfinite(self.attempt_timeout_seconds) and 0 < self.attempt_timeout_seconds <= 60 and
                self.attempt_timeout_seconds + 5 < self.lease_seconds):
            raise ValueError("Prazo da tentativa deve ser de até 60s e menor que o lease.")
        if not (1 <= self.max_pages <= 10 and 1 <= self.max_text_bytes <= 120000):
            raise ValueError("Limites de páginas ou texto inválidos.")
        if not (128 <= self.max_output_tokens <= 8192 and self.lease_seconds >= 90):
            raise ValueError("Limites de saída ou lease inválidos.")

    def _validate_budget_and_rates(self):
        if not (0 <= self.rate_limit_delay_seconds <= 300 and
                math.isfinite(self.min_interval_seconds) and 0 <= self.min_interval_seconds <= 30):
            raise ValueError("Intervalo de rate limit ou cadência inválido.")
        if not (0 <= self.retry_delay_seconds <= 60) or any(not x.is_finite() or x <= 0 for x in (
            self.max_file_cost_usd, self.input_usd_per_million, self.output_usd_per_million
        )):
            raise ValueError("Orçamento, preços e intervalo de tentativas inválidos.")
        if not math.isfinite(self.fallback_timeout_seconds) or not 0 < self.fallback_timeout_seconds <= 30:
            raise ValueError("Timeout do provedor de contingência deve estar em (0, 30].")

    def _validate_fallback(self):
        if self.fallback_provider not in ("", "groq", "openrouter", "mistral"):
            raise ValueError("Provedor de contingência não permitido.")
        if self.fallback_provider and not self.fallback_model:
            object.__setattr__(self, "fallback_model", FALLBACK_PROVIDER_DEFAULTS[self.fallback_provider])
        if self.fallback_model and not re.fullmatch(r"[A-Za-z0-9_.:/-]{1,100}", self.fallback_model):
            raise ValueError("Nome do modelo de contingência inválido.")
        if self.fallback_provider == "openrouter" and self.fallback_model != "openrouter/free" and not self.fallback_model.endswith(":free"):
            raise ValueError("OpenRouter só permite modelos gratuitos :free.")
        if self.fallback_provider in FALLBACK_PROVIDER_ALLOWLIST and self.fallback_model not in FALLBACK_PROVIDER_ALLOWLIST[self.fallback_provider]:
            raise ValueError("O modelo configurado não pertence à allowlist gratuita do provedor.")

    @property
    def attempt_reservation(self) -> Decimal:
        # Um token de texto ocupa pelo menos um byte. Margem cobre prompt,
        # esquema e envelope JSON. Sem ferramentas, mídia ou contexto remoto.
        input_bound = self.max_text_bytes + 16000
        return ((input_bound * self.input_usd_per_million +
                 self.max_output_tokens * self.output_usd_per_million) /
                Decimal(1000000)).quantize(Decimal("0.000001"), rounding="ROUND_UP")

    @classmethod
    def from_env(cls, env=None):
        source = os.environ if env is None else env
        model = source.get("GEMINI_MODEL", cls.model).strip()
        if model != cls.model and not all(source.get(name) for name in (
            "GEMINI_INPUT_USD_PER_MILLION", "GEMINI_OUTPUT_USD_PER_MILLION"
        )):
            raise ValueError("Ao alterar GEMINI_MODEL, configure os dois preços por milhão de tokens.")
        return cls(
            model=model,
            api_key=source.get("GEMINI_API_KEY", "").strip().strip('"').strip("'"),
            provider_terms_ready=source.get("SYLLABUS_PROVIDER_TERMS_READY", "false").lower() == "true",
            fallback_provider=source.get("SYLLABUS_FALLBACK_PROVIDER", "").strip().lower(),
            fallback_api_key=source.get("SYLLABUS_FALLBACK_API_KEY", "").strip().strip('"').strip("'"),
            fallback_model=source.get("SYLLABUS_FALLBACK_MODEL", "").strip(),
            fallback_timeout_seconds=float(source.get("SYLLABUS_FALLBACK_TIMEOUT_SECONDS", "15")),
            timeout_seconds=float(source.get("SYLLABUS_AI_TIMEOUT_SECONDS", "25")),
            attempt_timeout_seconds=float(source.get("SYLLABUS_ATTEMPT_TIMEOUT_SECONDS", "35")),
            max_attempts=int(source.get("SYLLABUS_MAX_ATTEMPTS", "3")),
            retry_delay_seconds=int(source.get("SYLLABUS_RETRY_DELAY_SECONDS", "4")),
            rate_limit_delay_seconds=int(source.get("SYLLABUS_RATE_LIMIT_DELAY_SECONDS", "65")),
            min_interval_seconds=float(source.get("SYLLABUS_MIN_INTERVAL_SECONDS", "4.0")),
            max_file_cost_usd=Decimal(source.get("SYLLABUS_MAX_FILE_COST_USD", "0.12")),
            input_usd_per_million=Decimal(source.get("GEMINI_INPUT_USD_PER_MILLION", "0.30")),
            output_usd_per_million=Decimal(source.get("GEMINI_OUTPUT_USD_PER_MILLION", "2.50")),
        )
