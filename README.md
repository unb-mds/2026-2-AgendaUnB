<p align="center"><img src="frontend/public/Logo-AgendaUnB2.png" width="64" alt=""></p>
<h1 align="center">Agenda UnB</h1>
<p align="center">Plataforma centralizada de eventos e organização acadêmica da Universidade de Brasília.</p>

<p align="center">
  <a href="https://github.com/unb-mds/2026-2-AgendaUnB/actions"><img src="https://img.shields.io/github/actions/workflow/status/unb-mds/2026-2-AgendaUnB/supabase-ci.yml?branch=dev&label=CI%20%26%20Testes&logo=github" alt="Status do CI"></a>
  <a href="https://agendaunb.com.br/docs"><img src="https://img.shields.io/badge/Docs-Mintlify-008bff?logo=readthedocs&logoColor=white" alt="Documentação Online"></a>
  <a href="https://github.com/unb-mds/2026-2-AgendaUnB/issues"><img src="https://img.shields.io/github/issues/unb-mds/2026-2-AgendaUnB?color=003366&label=Issues%20Abertas" alt="Issues Abertas"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/Licen%C3%A7a-MIT-008744" alt="Licença MIT"></a>
  <a href="https://mds.lappis.rocks/"><img src="https://img.shields.io/badge/UnB-MDS%202026%2F2%20%7C%20Grupo%20G8-003366" alt="UnB - MDS 2026/2"></a>
  <a href="sonar-project.properties"><img src="https://img.shields.io/badge/SonarQube-Passed%20%7C%20A%20%C2%B7%2087.1%25-008744?logo=sonarqubeserver&logoColor=white" alt="SonarQube Quality Gate Passed — Nota A e 87,1% de cobertura"></a>
</p>

<p align="center">
  <img src="frontend/public/bannerv2.png" alt="Banner Agenda UnB" width="760">
</p>

O **Agenda UnB** é uma plataforma web colaborativa de eventos e organização acadêmica desenvolvida para os estudantes e docentes da **Universidade de Brasília (UnB)** centralizarem sua rotina em um único lugar. O sistema integra um catálogo público de eventos dos campi a um organizador acadêmico inteligente com extração automatizada de datas de planos de ensino, e é totalmente gratuito e de código aberto.

## Documentação

- [Instalar e executar o Agenda UnB](docs/processo/execucao-local.md)
- [Documentação oficial](https://agendaunb.com.br/docs)
- [Arquitetura e modelo de dados](docs/arquitetura/visao-geral.md)
- [Requisitos do sistema](docs/produto/requisitos.md)
- [Diretrizes de acessibilidade](.github/ACCESSIBILITY.md)
- [Política de segurança](.github/SECURITY.md)
- [Contribuindo com o Agenda UnB](docs/processo/contribuindo.md)

Acesse a aplicação em funcionamento em **[agendaunb.com.br](https://agendaunb.com.br)**, ou explore nossos protótipos e quadros de planejamento no **[Figma](https://www.figma.com/board/RlZe9FgO3Bz3gPkxevs8UJ/AGENDA-UNB?node-id=1-217)** e no **[Miro](https://miro.com/app/board/uXjVHtiWi4U=/)**. Consulte também os [arquivos de documentação no repositório](docs/).

## Sobre o Agenda UnB

A rotina de um estudante da UnB costuma estar fragmentada: a grade fica no SIGAA, as datas de provas estão espalhadas em PDFs de planos de ensino e os eventos acadêmicos e culturais circulam por redes sociais, cartazes e grupos de WhatsApp. O Agenda UnB foi criado para reunir essas informações em uma única aplicação web produtiva, aberta e extensível.

### Experiências acadêmicas unificadas

Queremos permitir que cada estudante acompanhe a vida universitária e seus compromissos de estudo sem precisar alternar entre dezenas de portais. O Agenda UnB reúne dois eixos principais em uma interface responsiva (com temas claro e escuro):

- **Agenda do Campus:** Catálogo público de eventos acadêmicos, culturais e esportivos de todos os campi da UnB (**Darcy Ribeiro (Plano Piloto), FCTE (Gama), FCTS (Ceilândia), FUP (Planaltina) e FAL**), com visualização em lista ou calendário (mensal e semanal), filtros por área, campus e turno, além de salvamento na agenda pessoal e envio de sugestões com moderação.
- **Organizador Acadêmico.** Agenda pessoal com compromissos privados, eventos públicos salvos, lembretes e exportação para Google Agenda ou ICS. O envio de PDF ou texto autoriza a extração de candidatos a provas e trabalhos após sanitização automática. Cada pessoa revisa e confirma as datas que importa.

<p align="center">
  <img src="frontend/public/agendaunb-mobile.png" alt="Telas de Planos de ensino, página inicial e Meus Eventos do Agenda UnB, com botões para exportar a agenda e criar eventos" width="720">
</p>

### Arquitetura do projeto

O Agenda UnB foi estruturado com tecnologias modernas e gratuitas para garantir carregamento rápido, segurança de dados e facilidade de manutenção pela equipe:

<p align="center">
  <img src="https://img.shields.io/badge/Python-3776AB?style=for-the-badge&logo=python&logoColor=white" alt="Python">
  <img src="https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white" alt="FastAPI">
  <img src="https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React">
  <img src="https://img.shields.io/badge/PostgreSQL-316192?style=for-the-badge&logo=postgresql&logoColor=white" alt="PostgreSQL">
  <img src="https://img.shields.io/badge/Supabase-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white" alt="Supabase">
  <img src="https://img.shields.io/badge/GitHub%20Actions-2088FF?style=for-the-badge&logo=githubactions&logoColor=white" alt="GitHub Actions">
</p>

| Camada | Tecnologia | Finalidade |
| :--- | :--- | :--- |
| **Frontend** | React 19, Vite 6, React Router 7 | SPA responsiva com temas claro/escuro e tipografia *Orbitron + Inter* |
| **Backend (API)** | Python 3, FastAPI, SQLAlchemy 2, Pydantic 2 | API REST com validação automática, moderação e extração com IA |
| **Banco de Dados** | PostgreSQL (Supabase) | Dados relacionais protegidos por *Row Level Security (RLS)* |
| **Autenticação e Storage** | Supabase Auth & Storage | Google OAuth, e-mail/senha, JWT e buckets privados por usuário |
| **Documentação e CI** | Mintlify e GitHub Actions | Documentação publicada em `/docs` e validação da aplicação e das migrações |

### Estrutura do Repositório

```text
2026-2-AgendaUnB/
├── .agents/                  # Skills e diretrizes para agentes de IA no desenvolvimento
├── .github/                  # Workflows de CI/CD, jobs agendados e políticas do repositório
├── backend/
│   ├── scripts/              # Utilitários operacionais (privacidade, descarte de PDFs, benchmark)
│   ├── src/
│   │   ├── database/         # Conexão SQLAlchemy, modelos ORM e verificação de schema
│   │   ├── middlewares/      # Autenticação JWT, segurança HTTP e limites de upload
│   │   ├── modules/          # Módulos da API (account, classes, events, google_calendar, reminders, syllabus)
│   │   ├── services/         # Integrações compartilhadas (Supabase Storage)
│   │   ├── deployment.py     # Validações de CORS, TLS e ambiente de execução
│   │   └── main.py           # Ponto de entrada da API FastAPI
│   ├── tests/                # Suíte de testes automatizados em pytest
│   ├── Dockerfile            # Imagem Docker da API FastAPI (Render)
│   └── requirements.txt      # Dependências Python de produção
├── docs/                     # Documentação Mintlify (arquitetura, ADRs, produto, sprints, processo, atas)
├── frontend/
│   ├── api/                  # Serverless/proxy de suporte na hospedagem Vercel
│   ├── public/               # Ativos estáticos, páginas legais e imagens públicas
│   ├── search/               # Geração de índice de busca estática no build
│   ├── src/
│   │   ├── components/       # Componentes reutilizáveis da interface
│   │   ├── contexts/         # Contextos globais de autenticação e planos de ensino
│   │   ├── hooks/            # Hooks customizados React
│   │   ├── lib/              # Clientes HTTP, calendário, ICS, revisão e testes unitários
│   │   ├── pages/            # Páginas da aplicação (eventos, planos, sugestões, admin, configurações)
│   │   ├── styles/           # Folhas de estilo CSS (temas claro/escuro e responsividade)
│   │   ├── App.jsx           # Definição de rotas e layout principal
│   │   └── main.jsx          # Ponto de entrada da SPA React/Vite
│   ├── tests/                # Testes end-to-end com Playwright
│   ├── package.json          # Dependências e scripts npm do frontend
│   └── vite.config.js        # Configuração do bundler Vite
├── scripts/                  # Orquestração local (dev.py, start_supabase.py, render_legal.py)
├── supabase/                 # Migrações SQL (RLS, triggers, RPCs), config.toml e seed inicial
├── .env.example              # Modelo de variáveis de ambiente
├── Makefile                  # Atalhos de setup, execução local, banco e testes
├── render.yaml               # Manifesto de implantação da API no Render
├── sonar-project.properties  # Configuração de análise e cobertura do SonarQube
└── README.md
```

### Desenvolvimento produtivo e execução simplificada

O ambiente local do Agenda UnB utiliza **GNU Make**, **Supabase CLI** e **Docker**, permitindo que qualquer pessoa contribuidora suba o banco de dados, o backend e o frontend com poucos comandos e veja suas alterações em tempo real:

```bash
make setup
make dev
```

Para encerrar os serviços e parar os containers locais do Supabase, pressione `Ctrl+C` e execute `make stop`. Consulte o [guia de execução local](docs/processo/execucao-local.md).

### Modelo aberto, seguro e extensível

O Agenda UnB funciona em qualquer ambiente de desenvolvimento (com suporte nativo a VS Code, Docker e Supabase CLI) e segue padrões rigorosos de segurança e qualidade: perfis criados automaticamente via *triggers*, moderação atômica de sugestões estudantis, isolamento de dados privados por usuário e integração contínua automatizada.

O Agenda UnB é um projeto de código aberto da disciplina de **Métodos de Desenvolvimento de Software (MDS)** da UnB. Consulte o [guia de contribuição](docs/processo/contribuindo.md) e abra uma [issue no GitHub](https://github.com/unb-mds/2026-2-AgendaUnB/issues).

## Criadores

| <a href="https://github.com/thomas4ugust0"><img src="https://github.com/thomas4ugust0.png" width="170" alt="Thomas Araujo"/><br><sub><b>Thomas Araujo</b></sub></a><br>`FRONTEND` | <a href="https://github.com/heitormontt"><img src="https://github.com/heitormontt.png" width="170" alt="Heitor Monteiro"/><br><sub><b>Heitor Monteiro</b></sub></a><br>`BACKEND` | <a href="https://github.com/pontesluis"><img src="https://github.com/pontesluis.png" width="170" alt="Luis Davi"/><br><sub><b>Luis Davi</b></sub></a><br>`BANCO DE DADOS` |
| :---: | :---: | :---: |
| <a href="https://github.com/Bielziin07"><img src="https://github.com/Bielziin07.png" width="170" alt="Gabriel Escramin"/><br><sub><b>Gabriel Escramin</b></sub></a><br>`FRONTEND` | <a href="https://github.com/marrathomaz"><img src="https://github.com/marrathomaz.png" width="170" alt="Thomaz Marra"/><br><sub><b>Thomaz Marra</b></sub></a><br>`BACKEND` | <a href="https://github.com/felipecduque7"><img src="https://github.com/felipecduque7.png" width="170" alt="Felipe Duque"/><br><sub><b>Felipe Duque</b></sub></a><br>`BANCO DE DADOS` |

## Termos de uso e privacidade

Para mais informações sobre as políticas adotadas no Agenda UnB, cheque em: <br>
[Política de Privacidade](docs/produto/politica-de-privacidade.md) · [Termos de Uso](docs/produto/termos-de-uso.md).
