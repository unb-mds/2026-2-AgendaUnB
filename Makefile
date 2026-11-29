# As receitas usam Bash. No Windows, /bin/bash pode fazer o Make cair no
# cmd.exe; prefira o Bash do Git e nao o launcher do WSL presente no PATH.
ifeq ($(OS),Windows_NT)
    GIT_BASH := $(wildcard C:/Program\ Files/Git/bin/bash.exe)
    ifeq ($(GIT_BASH),)
        GIT_BASH := $(wildcard $(subst \,/,$(LOCALAPPDATA))/Programs/Git/bin/bash.exe)
    endif
    ifneq ($(GIT_BASH),)
        SHELL := $(GIT_BASH)
    else
        SHELL := bash.exe
    endif
else
    SHELL := /bin/bash
endif
.SHELLFLAGS := -c

# Diretorio raiz do projeto (caminho absoluto)
ROOT_DIR            := $(CURDIR)

# Configuracoes de Portas
BACKEND_PORT        ?= 8000
FRONTEND_PORT       ?= 5173
SUPABASE_STUDIO_PORT?= 14323

# Diretorio do venv Python
VENV_DIR            := $(ROOT_DIR)/backend/venv

# Deteccao de SO para executaveis do venv
ifeq ($(OS),Windows_NT)
    VENV_BIN    := $(VENV_DIR)/Scripts
    PYTHON      := $(VENV_BIN)/python.exe
    UVICORN     := $(VENV_BIN)/uvicorn.exe
    PIP         := $(VENV_BIN)/pip.exe
    SYS_PYTHON  := python
else
    VENV_BIN    := $(VENV_DIR)/bin
    PYTHON      := $(VENV_BIN)/python
    UVICORN     := $(VENV_BIN)/uvicorn
    PIP         := $(VENV_BIN)/pip
    SYS_PYTHON  := python3
endif

# Fallback se o venv estiver no padrao Unix (bin)
ifeq ($(wildcard $(VENV_DIR)/bin/python),$(VENV_DIR)/bin/python)
    VENV_BIN    := $(VENV_DIR)/bin
    PYTHON      := $(VENV_BIN)/python
    UVICORN     := $(VENV_BIN)/uvicorn
    PIP         := $(VENV_BIN)/pip
endif

.PHONY: all help setup dev run stop down db-start db-stop db-reset db-status db-migrate db-check backend frontend docs test test-backend clean check-env check-backend check-frontend events-collect events-collect-daemon syllabus-check syllabus-worker syllabus-worker-once sonar-start sonar-stop sonar-scan

# Alvo padrao: exibe ajuda com os comandos disponiveis
all: help

# ------------------------------------------------------------------------------
# Ajuda e Documentacao
# ------------------------------------------------------------------------------
help:
	@echo ""
	@echo "======================================================================"
	@echo " Agenda UnB - Comandos de Automacao (Make)"
	@echo "======================================================================"
	@echo "  make dev          - Sobe Banco (Supabase), Backend, Frontend e Worker Gemini juntos"
	@echo "  make setup        - Instala todas as dependencias e configura o .env"
	@echo "  make stop         - Encerra os containers do banco de dados (Supabase)"
	@echo ""
	@echo " Comandos Individuais:"
	@echo "  make backend      - Executa apenas a API FastAPI"
	@echo "  make frontend     - Executa apenas o servidor Vite do Frontend"
	@echo "  make docs         - Executa o servidor local de documentacao MkDocs"
	@echo ""
	@echo " Banco de Dados (Supabase Local):"
	@echo "  make db-start     - Inicia os containers do Supabase (PostgreSQL/Auth)"
	@echo "  make db-stop      - Para os containers do Supabase"
	@echo "  make db-reset     - Reaplica todas as migracoes e o seed inicial"
	@echo "  make db-status    - Exibe o status e URLs dos servicos Supabase"
	@echo "  make db-migrate   - Aplica migracoes pendentes no Supabase local, sem reset"
	@echo "  make db-check     - Verifica tabelas e colunas exigidas pela API"
	@echo ""
	@echo " Coleta de Eventos (Agenda UnB Notícias - #75):"
	@echo "  make events-collect        - Executa uma rodada do coletor de eventos"
	@echo "  make events-collect-daemon - Executa o coletor em modo continuo (daemon)"
	@echo ""
	@echo " Extracao de Planos de Ensino (Gemini - #51):"
	@echo "  make syllabus-check       - Valida RLS/privacidade e configuracao Gemini local"
	@echo "  make syllabus-worker      - Executa o worker de planos em modo continuo (daemon)"
	@echo "  make syllabus-worker-once - Processa um item da fila de planos (--once)"
	@echo ""
	@echo " Qualidade e Testes:"
	@echo "  make test         - Executa a suite de testes automatizados"
	@echo "  make sonar-start  - Sobe o SonarQube local em http://127.0.0.1:9000"
	@echo "  make sonar-stop   - Para o container local do SonarQube"
	@echo "  make sonar-scan   - Gera cobertura do backend e executa scan SonarQube (requer SONAR_TOKEN)"
	@echo "  make clean        - Limpa caches (__pycache__, pytest, dist)"
	@echo "======================================================================"
	@echo ""

# ------------------------------------------------------------------------------
# Verificacoes de Pre-requisitos
# ------------------------------------------------------------------------------
check-env:
	@if [ ! -f "$(ROOT_DIR)/.env" ]; then \
		echo "[INFO] Arquivo .env nao encontrado. Copiando de .env.example..."; \
		cp "$(ROOT_DIR)/.env.example" "$(ROOT_DIR)/.env"; \
	fi

check-backend:
	@if [ ! -f "$(PYTHON)" ]; then \
		echo "[INFO] Criando ambiente virtual em $(VENV_DIR)..."; \
		$(SYS_PYTHON) -m venv "$(VENV_DIR)" || python -m venv "$(VENV_DIR)"; \
	fi
	@echo "[INFO] Sincronizando dependencias do Backend..."
	@"$(PYTHON)" -m pip install -r "$(ROOT_DIR)/backend/requirements-dev.txt"

check-frontend:
	@if [ ! -f "$(ROOT_DIR)/frontend/node_modules/vite/bin/vite.js" ]; then \
		echo "[INFO] Instalando dependencias do Frontend..."; \
		cd "$(ROOT_DIR)/frontend" && npm ci --no-audit --no-fund; \
	fi

# ------------------------------------------------------------------------------
# Setup Completo
# ------------------------------------------------------------------------------
setup: check-env check-backend
	@echo "[INFO] Sincronizando dependencias do Frontend..."
	@cd "$(ROOT_DIR)/frontend" && npm ci --no-audit --no-fund
	@echo "[SETUP] Iniciando configuracao completa do ambiente..."
	@echo "[SETUP] Inicializando banco de dados Supabase..."
	@"$(PYTHON)" "$(ROOT_DIR)/scripts/start_supabase.py"
	@echo ""
	@echo "[OK] Setup concluido com sucesso!"
	@echo "Execute: make dev"

# ------------------------------------------------------------------------------
# Execucao Principal (Back + Front + Banco em 1 comando)
# ------------------------------------------------------------------------------
run: dev

dev: check-env check-backend check-frontend db-start
	@$(MAKE) db-migrate
	@$(MAKE) db-check
	@$(MAKE) syllabus-check
	@"$(PYTHON)" "$(ROOT_DIR)/scripts/dev.py" --backend-port $(BACKEND_PORT) --frontend-port $(FRONTEND_PORT)

# ------------------------------------------------------------------------------
# Servicos Individuais
# ------------------------------------------------------------------------------
backend: check-env check-backend
	@$(MAKE) db-check
	@$(MAKE) syllabus-check
	@echo "[INFO] Iniciando Backend FastAPI na porta $(BACKEND_PORT)..."
	@cd "$(ROOT_DIR)/backend" && "$(PYTHON)" -m uvicorn src.main:app --host 127.0.0.1 --port $(BACKEND_PORT)

frontend: check-frontend
	@echo "[INFO] Iniciando Frontend React na porta $(FRONTEND_PORT)..."
	@cd "$(ROOT_DIR)/frontend" && AGENDA_BACKEND_PORT=$(BACKEND_PORT) npm run dev -- --port $(FRONTEND_PORT) --strictPort

docs:
	@echo "[INFO] Iniciando servidor MkDocs em http://127.0.0.1:8008..."
	@mkdocs serve -f .github/mkdocs.yml -a 127.0.0.1:8008

# ------------------------------------------------------------------------------
# Banco de Dados (Supabase)
# ------------------------------------------------------------------------------
db-start:
	@echo "[INFO] Verificando / Iniciando Supabase..."
	@if [ -x "$(PYTHON)" ]; then \
		"$(PYTHON)" "$(ROOT_DIR)/scripts/start_supabase.py"; \
	else \
		npx supabase start; \
	fi

db-stop:
	@echo "[INFO] Parando containers do Supabase..."
	@npx supabase stop

db-reset:
	@echo "[INFO] Resetando banco e reaplicando migracoes/seed..."
	@npx supabase db reset

db-status:
	@npx supabase status

db-migrate:
	@npx supabase migration up --local

db-check: check-env check-backend
	@cd "$(ROOT_DIR)/backend" && "$(PYTHON)" -m src.database.check_schema

# ------------------------------------------------------------------------------
# Coleta de Eventos (Agenda UnB Notícias)
# ------------------------------------------------------------------------------
events-collect: check-backend
	@echo "[COLLECT] Executando coleta de eventos da Agenda UnB Notícias..."
	@cd "$(ROOT_DIR)/backend" && PYTHONPATH=. "$(PYTHON)" -m src.modules.events.collector $(COLLECT_ARGS)

events-collect-daemon: check-backend
	@echo "[COLLECT] Executando coletor de eventos em modo continuo/daemon..."
	@cd "$(ROOT_DIR)/backend" && PYTHONPATH=. "$(PYTHON)" -m src.modules.events.collector --daemon $(COLLECT_ARGS)

# ------------------------------------------------------------------------------
# Extracao de Planos de Ensino (Gemini)
# ------------------------------------------------------------------------------
syllabus-check: check-env
	@if [ ! -f "$(PYTHON)" ]; then $(MAKE) check-backend; fi
	@cd "$(ROOT_DIR)/backend" && PYTHONPATH=. "$(PYTHON)" -m src.modules.syllabus.privacy

syllabus-worker: check-env
	@if [ ! -f "$(PYTHON)" ]; then $(MAKE) check-backend; fi
	@echo "[WORKER] Executando worker de planos de ensino em modo continuo (daemon)..."
	@cd "$(ROOT_DIR)/backend" && PYTHONPATH=. "$(PYTHON)" -m src.modules.syllabus.worker

syllabus-worker-once: check-env
	@if [ ! -f "$(PYTHON)" ]; then $(MAKE) check-backend; fi
	@echo "[WORKER] Executando uma rodada do worker de planos de ensino (--once)..."
	@cd "$(ROOT_DIR)/backend" && PYTHONPATH=. "$(PYTHON)" -m src.modules.syllabus.worker --once

stop: db-stop
	@echo "[OK] Todos os servicos foram paralisados."

down: stop

# ------------------------------------------------------------------------------
# Testes e Qualidade
# ------------------------------------------------------------------------------
test: test-backend

test-backend: check-backend
	@echo "[TEST] Executando suite de testes do Backend..."
	@cd "$(ROOT_DIR)/backend" && $(PYTHON) -m pytest tests/ 2>/dev/null || \
		(cd "$(ROOT_DIR)/backend" && $(PYTHON) -m pytest tests/) || \
		(echo "[DICA] Certifique-se de instalar as dependencias de teste com: $(PIP) install -r $(ROOT_DIR)/backend/requirements-dev.txt" && exit 1)

sonar-start:
	@echo "[SONAR] Verificando container agendaunb-sonarqube..."
	@if docker ps -a --format '{{.Names}}' | grep -qx 'agendaunb-sonarqube'; then \
		docker start agendaunb-sonarqube; \
	else \
		docker run -d --name agendaunb-sonarqube -p 9000:9000 \
			-v sonarqube_data:/opt/sonarqube/data \
			-v sonarqube_extensions:/opt/sonarqube/extensions \
			-v sonarqube_logs:/opt/sonarqube/logs \
			sonarqube:community; \
	fi
	@echo "[SONAR] Disponivel em http://127.0.0.1:9000 (aguarde a inicializacao concluir)."

sonar-stop:
	@echo "[SONAR] Parando container agendaunb-sonarqube..."
	@docker stop agendaunb-sonarqube

sonar-scan: check-backend
	@if [ -z "$(SONAR_TOKEN)" ]; then \
		echo "[ERRO] Defina SONAR_TOKEN para executar o scan (ex.: make sonar-scan SONAR_TOKEN=squ_...)."; \
		exit 1; \
	fi
	@echo "[SONAR] Gerando relatorio de cobertura do backend e frontend..."
	@cd "$(ROOT_DIR)/backend" && DATABASE_URL="sqlite+pysqlite:///:memory:" APP_ENV="local" "$(PYTHON)" -m pytest tests --cov=src --cov-report=xml:coverage.xml -q -ra
	@"$(PYTHON)" -c "from pathlib import Path; import re; p = Path('$(ROOT_DIR)/backend/coverage.xml'); p.write_text(re.sub(r'<source>.*?backend[\\\\/]src</source>', '<source>backend/src</source>', p.read_text(encoding='utf-8')), encoding='utf-8')"
	@mkdir -p "$(ROOT_DIR)/frontend/coverage"
	@cd "$(ROOT_DIR)/frontend" && node --test --experimental-test-coverage --test-reporter=lcov --test-reporter-destination=coverage/lcov.info src/lib/*.test.js
	@"$(PYTHON)" -c "from pathlib import Path; p = Path('$(ROOT_DIR)/frontend/coverage/lcov.info'); lines = [('SF:frontend/' + l[3:].split('frontend/', 1)[-1] if l.startswith('SF:') else l) for l in p.read_text(encoding='utf-8').replace(chr(92), '/').splitlines()]; p.write_text('\n'.join(lines) + '\n', encoding='utf-8')"
	@echo "[SONAR] Executando sonar-scanner-cli..."
	@MSYS_NO_PATHCONV=1 docker run --rm --add-host=host.docker.internal:host-gateway \
		-e SONAR_HOST_URL="http://host.docker.internal:9000" \
		-e SONAR_TOKEN="$(SONAR_TOKEN)" \
		-v "$(ROOT_DIR):/usr/src" \
		-v sonarqube_scanner_cache:/opt/sonar-scanner/.sonar \
		sonarsource/sonar-scanner-cli

clean:
	@echo "[CLEAN] Limpando caches e arquivos temporarios..."
	@find . -type d -name "__pycache__" -exec rm -rf {} + 2>/dev/null || true
	@find . -type f -name "*.pyc" -delete 2>/dev/null || true
	@find . -type d -name ".pytest_cache" -exec rm -rf {} + 2>/dev/null || true
	@rm -rf frontend/dist 2>/dev/null || true
	@echo "[OK] Limpeza concluida!"
