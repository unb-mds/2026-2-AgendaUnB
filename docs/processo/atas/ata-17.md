---
title: "Reunião 17 — 24 de nov. de 2026"
description: "Ata da Reunião 17 do Grupo 8 (MDS) — ensaio geral da Release 2, divisão de partes da apresentação, esclarecimento de regras de negócio e consolidação dos 6 escopos de domínio para a banca."
sidebarTitle: "Ata 17 (24/11)"
---

**24 de nov. de 2026 | Reunião 17 Grupo 8 MDS**  
**Sprint:** [Sprint 08](/sprints/sprint-8)  
**Participantes:** Felipe Couto Duque, Gabriel Escramin Lourenço, Heitor Gomes Monteiro, Luis Davi Pontes da Silva, Thomas Augusto Amorim de Araujo, Thomaz Marra Martins.  
**Arquivo para download:** [Baixar Ata 17 em PDF](/processo/atas/pdf/ata-17.pdf)

## Anotações

- **Ensaio geral e alinhamento pré-apresentação da [Release 2 (`v1.0.0`)](/processo/release-notes/v1-0-0):** reunião com todos os integrantes do Grupo G8 para definir a divisão das partes da apresentação oficial (`25/11/2026`), esclarecer dúvidas conceituais do projeto e regras de negócio vigentes e consolidar os escopos técnicos de domínio de cada integrante perante a banca.
- **Divisão das partes na apresentação:**
  - **Gabriel Escramin Lourenço:** apresentação inicial;
  - **Thomas Augusto Amorim de Araujo:** eventos;
  - **Felipe Couto Duque:** seleção de turmas nos planos de ensino;
  - **Luis Davi Pontes da Silva:** envio de planos de ensino;
  - **Thomaz Marra Martins:** sugestões de eventos públicos e extração de eventos da Agenda UnB;
  - **Heitor Gomes Monteiro:** página do admin.
- **Esclarecimento conceitual e regras de negócio:** revisão coletiva do escopo da R1/R2, regras de compartilhamento automático da `v1` de planos, distinção entre eventos salvos e redirecionamento (*Conferir evento*), fluxo de revisão assistida de datas extraídas pela IA, políticas de papéis/moderação e privacidade/LGPD.
- **Consolidação dos escopos de domínio (6 escopos complementares — 2 por frente):** definidos os donos técnicos de cada frente (**Front-end**, **Back-end** e **Banco de Dados**) para roteamento direto das perguntas da banca (produto, código, banco, IA, infraestrutura, segurança e processo).

## Divisão de escopos de domínio para a banca

### Frente 1 — Front-end

#### Escopo 1 · Produto, Autenticação, Planos/Turmas (UI) e Entrega
- **Responsável:** **Thomas Augusto Amorim de Araujo** (PO + Front-end)
- **Domínio técnico e de produto:**
  - Visão do produto, escopo da R1/R2, priorização de requisitos (`RF01–RF21`, `RNF01–RNF13`) e contratos da entrega ([visao.md](/produto/visao), [requisitos.md](/produto/requisitos), [matriz-rastreabilidade.md](/matriz-rastreabilidade)).
  - Fluxo de autenticação no front: cadastro/login e-mail e senha, confirmação/recuperação via SMTP, Google OAuth, bloqueio de `@aluno.unb.br` para professor e `AuthContext` (`#74`).
  - Telas de **Painel Administrativo** (`/admin`, `#37`), **Minhas Turmas / Catálogo Followw** (`#71`), **Envio e Biblioteca de Planos de Ensino** (`/plano-de-ensino`, `S6-F01`, `#78`, compartilhamento automático da `v1`).
  - Publicação no **Vercel**, domínio `agendaunb.com.br`, SEO e documentação canônica no **Mintlify** (`#76`, `#86`).
- **Perguntas de banca que puxa para si:**
  - *"Qual problema o Agenda UnB resolve e o que mudou da R1 para a R2?"*
  - *"Por que vocês decidiram compartilhar automaticamente a `v1` do plano e abandonar o scraping do SIGAA?"*
  - *"Como funciona o fluxo de login, confirmação de e-mail e acesso de visitante vs. estudante vs. professor vs. admin no front?"*

#### Escopo 2 · Experiência de Agenda, Eventos, Exportação Google/ICS e Qualidade (UX/RNF)
- **Responsável:** **Gabriel Escramin Lourenço** (Front-end)
- **Domínio técnico e de produto:**
  - Design System (*The Neon Campus*, Glassmorphism, Orbitron/Inter, temas claro/escuro com persistência, cards retangulares padronizados) e artefatos UX/Figma (`#44`, [frontend.md](/arquitetura/frontend)).
  - Catálogo público (`/eventos`), página de detalhes (`/evento/:id`), busca e filtros combináveis (área, campus, turno, intervalo), **Calendário mensal/semanal** (`#14`, `#15`, `#36`, `#80`).
  - Fluxo de **revisão assistida de candidatos** extraídos pela IA antes de salvar em *Meus Eventos* (`S6-F02`, `#73`) e fila de moderação/sugestões.
  - **Exportação direta ao Google Agenda** (agenda secundária *"Agenda UnB"*, seleção em lote, reexportação) + fallback `.ics` (`#82`).
  - **Homologação de RNFs:** responsividade (`360px+`), acessibilidade **WCAG 2.1 AA**, navegação por teclado e testes entre navegadores (`#85`).
- **Perguntas de banca que puxa para si:**
  - *"Como o usuário alterna entre lista e calendário e distingue eventos públicos salvos de compromissos privados?"*
  - *"Como a interface garante que nenhuma data errada da IA entre na agenda sem revisão humana?"*
  - *"Como vocês validaram acessibilidade (WCAG), responsividade e exportação para Google Calendar / Apple / Outlook?"*

### Frente 2 — Back-end

#### Escopo 3 · Arquitetura da API, Domínio de Eventos, Versões/Votos e Processo Ágil
- **Responsável:** **Thomaz Marra Martins** (Scrum Master + Back-end)
- **Domínio técnico e de produto:**
  - Arquitetura monolítica **FastAPI + SQLAlchemy 2 + Pydantic 2**, middleware JWT (`get_current_user`) e tratamento global de erros ([visao-geral.md](/arquitetura/visao-geral), [api-specs.md](/api-specs), [ADR-004](/arquitetura/adrs/adr-004-api-monolitica), [ADR-005](/arquitetura/adrs/adr-005-validacao-de-sessao)).
  - CRUD de eventos públicos e pessoais (`#13`), **Eventos Salvos vs. Conferir Evento** (redirecionamento agregado independente de inscrição, `#79`, [ADR-008](/arquitetura/adrs/adr-008-vinculos-de-eventos-publicos)) e gestão de categorias restrita a admin (`#80`).
  - **Consulta, confirmação idempotente, compartilhamento, versionamento e votação de planos** (`S6-B01`, `#72`, `#77`, [ADR-010](/arquitetura/adrs/adr-010-versoes-e-confirmacao-de-planos)) e contratos de exportação Google idempotente ([ADR-012](/arquitetura/adrs/adr-012-exportacao-google-idempotente)).
  - **Gestão ágil e processo:** cadência das 8 sprints, atas, política de 1 branch/1 PR por issue e fluxo `dev → main` ([contribuindo.md](/processo/contribuindo)).
- **Perguntas de banca que puxa para si:**
  - *"Por que manter uma API FastAPI monolítica junto de RPCs Supabase em vez de microsserviços ou tudo em REST?"*
  - *"Como vocês evitam duplicação de eventos ao confirmar um plano duas vezes ou ao reexportar para o Google Agenda?"*
  - *"Como o time organizou as sprints, lidou com atrasos/realocações (ex.: `#38`, `#40`, `#51`) e controlou os PRs?"*

#### Escopo 4 · Extração Assíncrona com IA (Gemini), Workers, Followw e Lembretes
- **Responsável:** **Heitor Gomes Monteiro** (Back-end)
- **Domínio técnico e de produto:**
  - Pipeline de **upload e processamento assíncrono de planos de ensino** (`#40`, `#51`): validação de PDF selecionável (até 10 MB / 10 páginas) e texto bruto, extração local com descarte imediato do PDF, sanitização prévia de dados sensíveis e envio estruturado ao **Gemini** ([ADR-003](/arquitetura/adrs/adr-003-minimizar-dados-de-planos), [ADR-014](/arquitetura/adrs/adr-014-processamento-assincrono-planos-ia)).
  - Fila persistida no PostgreSQL (`fila_processamento_ia`), *lease*, retry com limite de tentativas/orçamento, tratamento de `429`/timeout, defesa contra *prompt injection* (texto tratado como dado) e benchmarks de latência (`RNF06` < 20 s).
  - **Adaptador do catálogo público Followw** (`#70`, [ADR-009](/arquitetura/adrs/adr-009-catalogo-publico-de-turmas)): consultas públicas sem token de usuário, cache local resiliente e tolerância a indisponibilidade (`RNF11`).
  - **Lembretes persistentes 24h** e scheduler idempotente (`#81`, [ADR-013](/arquitetura/adrs/adr-013-lembretes-persistentes)): reprogramação ao editar data e cancelamento ao remover evento salvo.
- **Perguntas de banca que puxa para si:**
  - *"O que acontece se o servidor reiniciar no meio da extração de um PDF ou se o Gemini retornar 429/timeout?"*
  - *"Como vocês mediram a acurácia da IA, evitaram datas inventadas e garantiram que o PDF não vaze dados pessoais?"*
  - *"Se o Followw sair do ar hoje, o sistema para de funcionar? Como os lembretes de 24h evitam disparos duplicados?"*

### Frente 3 — Banco de Dados

#### Escopo 5 · Modelagem Relacional, Migrações SQL, Privacidade e LGPD
- **Responsável:** **Felipe Couto Duque** (Banco de Dados)
- **Domínio técnico e de produto:**
  - **Modelo Entidade-Relacionamento (DER)** completo e dicionário de dados ([modelo-de-dados.md](/arquitetura/modelo-de-dados), [banco-de-dados.md](/arquitetura/banco-de-dados)): `profiles`, `campus`, `categories`, `eventos`, `eventos_pessoais`, `eventos_salvos`, `disciplinas`, `ofertas_turma`, `vinculos_turma`, `planos_ensino`, `versoes_plano`, `avaliacoes`, `votos_avaliacao`, `lembretes`, `notificacoes`.
  - Governança de **migrações SQL versionadas** (`supabase/migrations/`, [ADR-007](/arquitetura/adrs/adr-007-migracoes-sql)), integridade referencial, constraints (`CHECK` de e-mail `@unb.br` para professor, unicidade de vínculos e importações) e compatibilidade com o ORM.
  - **Privacidade, LGPD e ciclo de vida dos dados** (`#83`, [privacidade.md](/processo/privacidade)): inventário de dados e operadores (Supabase, Vercel, Render, Gemini, Google Calendar, Followw), separação entre aceite de termos e consentimentos, exportação dos dados do titular em JSON, exclusão completa da conta em `/configuracoes` e descarte de PDFs legados.
- **Perguntas de banca que puxa para si:**
  - *"Como o banco modela a relação entre oferta de turma, versões de plano, candidatos e eventos pessoais sem sobrescrever a agenda dos colegas?"*
  - *"Como vocês garantem que uma migração não quebre dados já existentes em produção?"*
  - *"Como o sistema atende à LGPD quando um usuário pede exportação dos dados ou exclusão da conta?"*

#### Escopo 6 · Segurança em Camadas (RLS/RPCs), Coleta UnB Notícias, CI e Infraestrutura
- **Responsável:** **Luis Davi Pontes da Silva** (Banco de Dados)
- **Domínio técnico e de produto:**
  - **Segurança em camadas** (`#42`, `#43`, `S6-D02`, `#84`, [seguranca.md](/processo/seguranca), [ADR-001](/arquitetura/adrs/adr-001-integracao-fastapi-supabase), [ADR-006](/arquitetura/adrs/adr-006-autorizacao-em-camadas)): políticas **RLS** por proprietário/papel em todas as tabelas e no bucket privado `syllabus_files`, triggers (`tg_cria_perfil`, `tg_email_imutavel`), RPCs administrativas, confirmação transacional (`confirmar_importacao`) e auditoria *cross-user* (incluindo tokens OAuth do Google Calendar).
  - **Coleta periódica da Agenda UnB Notícias e datas civis** (`#75`, [dados-de-eventos.md](/arquitetura/dados-de-eventos), [ADR-011](/arquitetura/adrs/adr-011-datas-civis-e-instantes)): staging (`eventos_coletados`), deduplicação por `url_origem` e hash, distinção entre datas civis e instantes com fim exclusivo (`America/Sao_Paulo`), publicação automática vs. fila de revisão e preservação de edições locais.
  - **Infraestrutura orçamento zero, CI/CD e operação** (`#68`, `#76`, [implantacao.md](/implantacao), [ADR-002](/arquitetura/adrs/adr-002-separar-hospedagem-e-ambientes)): separação Vercel (front) + Render (API/workers) + Supabase Cloud (banco/Auth/Storage), SMTP externo, GitHub Actions (testes de back, front e migrações em PostgreSQL real) e estratégia de backup/rollback.
- **Perguntas de banca que puxa para si:**
  - *"Se houver um bug na API FastAPI, um estudante consegue ler o plano privado de outro ou virar admin? Como o RLS bloqueia isso?"*
  - *"Como a coleta da Agenda UnB Notícias evita eventos duplicados, trata eventos de dia inteiro (`00:00`) e respeita moderação manual?"*
  - *"Como vocês rodam toda a aplicação, jobs e SMTP com custo zero e garantem que um PR não quebre o banco no CI?"*

### Tabela rápida de roteamento na apresentação (Q&A)

| Assunto da Pergunta | Quem responde | Apoio imediato |
| :--- | :--- | :--- |
| Produto, escopo R1/R2, auth no front, admin, turmas/planos UI, Mintlify/SEO | **Thomas** (Front / PO) | Gabriel |
| Design System, calendário, filtros, revisão de candidatos, Google Agenda UI, WCAG/RNF | **Gabriel** (Front) | Thomas |
| Arquitetura FastAPI, eventos salvos/redirecionamento, versões/votos, gestão das sprints | **Thomaz** (Back / SM) | Heitor |
| Extração com IA (Gemini), fila/workers, Followw, lembretes 24h | **Heitor** (Back) | Thomaz |
| DER, tabelas, migrações SQL, constraints, LGPD/privacidade/exclusão de conta | **Felipe** (Dados) | Luis |
| RLS, RPCs, auditoria de segurança, coleta UnB Notícias, datas civis, CI e infra/deploy | **Luis** (Dados) | Felipe |

## Ações necessárias

- Revisar individualmente os fluxos da demonstração conforme a divisão acordada e alinhar as transições entre os integrantes para a apresentação em `25/11/2026`.
- Preparar o ambiente publicado (`agendaunb.com.br`), contas de demonstração (visitante, estudante, professor e admin) e planos de ensino de teste antes do início da banca.
- Consolidar a documentação final no Mintlify com a Ata 17 e validar o roteamento de perguntas de banca conforme os 6 escopos definidos.
