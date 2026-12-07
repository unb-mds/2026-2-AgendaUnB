import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import '../styles/team-showcase.css'

export const TEAM_MEMBERS = [
  {
    name: 'Thomas Araujo',
    leadershipRole: 'Product Owner',
    leadershipIcon: 'workspace_premium',
    role: 'Frontend',
    discipline: 'frontend',
    roleIcon: 'web',
    github: 'thomas4ugust0',
    email: 'thomasgusto12@gmail.com',
    foto: 'https://github.com/thomas4ugust0.png',
    summary:
      'Liderou a equipe na construção do Agenda UnB, implementando a arquitetura visual da interface, refinamento da extração de planos de ensino com IA e estabilidade dos testes Playwright e verificações via SonarQube.',
    tracks: [
      {
        title: 'Interface & Design System',
        icon: 'palette',
        skills: [
          'React & Vite SPA em Halftone',
          'Otimização de UI e UX ',
          'Qualidade e Manutenção do Produto',
          'Aplicação de SMTP Personalizado',
        ],
      },
      {
        title: 'Integração & Qualidade',
        icon: 'verified',
        skills: [
          'Refinamento de IA (Gemini/Groq)',
          'Google OAuth e SEO',
          'QA com Playwright + SonarQube',
          'Deploy do Agenda UnB',
        ],
      },
    ],
  },
  {
    name: 'Thomaz Marra',
    leadershipRole: 'Scrum Master',
    leadershipIcon: 'sprint',
    role: 'Backend',
    discipline: 'backend',
    roleIcon: 'dns',
    github: 'marrathomaz',
    email: 'marrathomaz05@gmail.com',
    foto: 'https://github.com/marrathomaz.png',
    summary:
      'Implementou a API de eventos, o coletor automatizado do portal Agenda UnB, compartilhamento de planos com votos, confirmação idempotente e integração Google Calendar.',
    tracks: [
      {
        title: 'APIs & Coleta',
        icon: 'api',
        skills: [
          'FastAPI & CRUD de Eventos',
          'Coletor de eventos do UnB Notícias',
          'Compartilhamento & Votos',
          'Confirmação Idempotente',
        ],
      },
      {
        title: 'Auth & Verificação',
        icon: 'verified_user',
        skills: [
          'Google Calendar OAuth',
          'Controle de Papéis (@unb.br)',
          'Históricos & Lembretes',
          'Relatórios de Validação',
        ],
      },
    ],
  },
  {
    name: 'Luis Davi',
    role: 'Banco de Dados',
    discipline: 'database',
    roleIcon: 'database',
    github: 'pontesluis',
    email: 'pontesluis1912@gmail.com',
    foto: 'https://github.com/pontesluis.png',
    summary:
      'Construiu a base relacional, políticas RLS, transações de privacidade e resiliência dos workers de IA com fallback em produção e documentação de arquitetura, além de implementar o Google OAuth localmente.',
    tracks: [
      {
        title: 'Dados & Segurança',
        icon: 'shield',
        skills: [
          'PostgreSQL & Supabase',
          'Row-Level Security (RLS)',
          'Migrations & Constraints',
          'Privacidade Transacional',
        ],
      },
      {
        title: 'Infraestrutura & IA',
        icon: 'hub',
        skills: [
          'Fallback IA (Groq/Gemini)',
          'Workers Assíncronos',
          'CI/CD & Jobs em Produção',
          'ADRs & Arquitetura',
        ],
      },
    ],
  },
  {
    name: 'Gabriel Escramin',
    role: 'Frontend',
    discipline: 'frontend',
    roleIcon: 'web',
    github: 'Bielziin07',
    email: 'escramingabriel@gmail.com',
    foto: 'https://github.com/Bielziin07.png',
    summary:
      'Desenvolveu a jornada completa de eventos, calendário multi-dia no fuso de Brasília, filtros combináveis, fila de moderação e refinamento de acessibilidade.',
    tracks: [
      {
        title: 'Eventos & Calendário',
        icon: 'calendar_month',
        skills: [
          'Calendário Multi-dia (BRT)',
          'Filtros Combináveis & UX',
          'Revisão de Planos na Agenda',
          'Navegação & Menu de Perfil',
        ],
      },
      {
        title: 'Qualidade & Produto',
        icon: 'accessibility_new',
        skills: [
          'Acessibilidade WCAG AA',
          'Moderação & Categorias',
          'Testes de Contrato & E2E',
          'Personas & Docs Frontend',
        ],
      },
    ],
  },
  {
    name: 'Heitor Monteiro',
    role: 'Backend',
    discipline: 'backend',
    roleIcon: 'dns',
    github: 'heitormontt',
    email: 'heitormont.unb@gmail.com',
    foto: 'https://github.com/heitormontt.png',
    summary:
      'Estruturou o pipeline assíncrono de leitura de planos de ensino com IA, a sanitização automática de dados pessoais (LGPD) e testes integrados no Supabase.',
    tracks: [
      {
        title: 'Backend & Extração IA',
        icon: 'memory',
        skills: [
          'FastAPI & Python',
          'Leitura de PDF & Texto',
          'Minimização de PII (LGPD)',
          'Upload & Revisão de Planos',
        ],
      },
      {
        title: 'Qualidade & Contratos',
        icon: 'fact_check',
        skills: [
          'Testes Automatizados',
          'Validação Supabase Local',
          'Contratos REST da API',
          'Implementação de IA (Gemini)',
        ],
      },
    ],
  },
  {
    name: 'Felipe Duque',
    role: 'Banco de Dados',
    discipline: 'database',
    roleIcon: 'database',
    github: 'felipecduque7',
    email: 'felipecoutoduque07@gmail.com',
    foto: 'https://github.com/felipecduque7.png',
    summary:
      'Modelou as tabelas de planos, eventos, lembretes e compartilhamento no PostgreSQL, além do endurecimento de segurança, buckets RLS e exportação de dados.',
    tracks: [
      {
        title: 'Modelagem & SQL',
        icon: 'schema',
        skills: [
          'Modelagem PostgreSQL',
          'Migrations & Integridade',
          'Buckets & Políticas RLS',
          'Endurecimento de Segurança',
        ],
      },
      {
        title: 'Privacidade & Testes',
        icon: 'gpp_good',
        skills: [
          'Exportação & Ciclo de Conta',
          'Testes SQL no PostgreSQL',
          'Termos de uso e privacidade',
          'Documentação de Dados',
        ],
      },
    ],
  },
]

const HALFTONE_PATTERNS = {
  frontend: { freqX: 0.65, freqY: 0.48, phase: 0.3 },
  backend: { freqX: 0.42, freqY: 0.72, phase: 1.45 },
  database: { freqX: 0.56, freqY: 0.56, phase: 2.6 },
}

function buildHalftoneDots(discipline, cols, rows, step) {
  const cfg = HALFTONE_PATTERNS[discipline] || HALFTONE_PATTERNS.frontend
  const dots = []
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const u = col / Math.max(1, cols - 1)
      const v = row / Math.max(1, rows - 1)
      // Anchor dots softly toward the top-right corner with an organic wave envelope.
      const cornerReach = Math.max(0, u * 0.72 + (1 - v) * 0.72 - 0.34)
      const wave = 0.55 + 0.45 * Math.sin(col * cfg.freqX + row * cfg.freqY + cfg.phase)
      const radius = cornerReach * wave * (step * 0.34)
      if (radius < 0.45) continue
      dots.push({
        key: `${row}-${col}`,
        cx: Math.round((col * step + step * 0.5) * 10) / 10,
        cy: Math.round((row * step + step * 0.5) * 10) / 10,
        r: Math.round(radius * 100) / 100,
        opacity: Math.round((0.18 + Math.min(1, cornerReach) * 0.56) * 100) / 100,
      })
    }
  }
  return dots
}

function HalftoneCorner({ discipline, variant = 'card' }) {
  const cols = variant === 'dossier' ? 14 : 9
  const rows = variant === 'dossier' ? 8 : 6
  const step = variant === 'dossier' ? 14 : 12

  const dots = useMemo(
    () => buildHalftoneDots(discipline, cols, rows, step),
    [discipline, cols, rows, step],
  )

  return (
    <svg
      className={`team-halftone team-halftone--${variant}`}
      viewBox={`0 0 ${cols * step} ${rows * step}`}
      aria-hidden="true"
      focusable="false"
    >
      {dots.map((dot) => (
        <circle
          key={dot.key}
          cx={dot.cx}
          cy={dot.cy}
          r={dot.r}
          fill="currentColor"
          fillOpacity={dot.opacity}
        />
      ))}
    </svg>
  )
}

function GitHubIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" />
    </svg>
  )
}

function canUseViewTransition() {
  if (typeof document === 'undefined' || typeof document.startViewTransition !== 'function') {
    return false
  }
  return !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

export default function TeamShowcase() {
  const [activeGithub, setActiveGithub] = useState(null)
  const [morphingGithub, setMorphingGithub] = useState(null)
  const dialogRef = useRef(null)
  const closeButtonRef = useRef(null)
  const triggerRefs = useRef(new Map())
  const activeTransitionRef = useRef(null)

  const activeIndex = useMemo(
    () => TEAM_MEMBERS.findIndex((member) => member.github === activeGithub),
    [activeGithub],
  )
  const activeMember = activeIndex >= 0 ? TEAM_MEMBERS[activeIndex] : null

  const openMember = useCallback((github) => {
    const dialog = dialogRef.current
    if (!dialog) return

    const commitOpen = () => {
      flushSync(() => {
        setActiveGithub(github)
        setMorphingGithub(null)
      })
      if (!dialog.open) {
        dialog.showModal()
      }
    }

    if (!canUseViewTransition()) {
      commitOpen()
      closeButtonRef.current?.focus({ preventScroll: true })
      return
    }

    flushSync(() => {
      setMorphingGithub(github)
    })

    const transition = document.startViewTransition(() => {
      commitOpen()
    })
    activeTransitionRef.current = transition

    transition.finished
      .catch(() => {})
      .finally(() => {
        if (activeTransitionRef.current === transition) {
          activeTransitionRef.current = null
        }
        setMorphingGithub(null)
        closeButtonRef.current?.focus({ preventScroll: true })
      })
  }, [])

  const closeDossier = useCallback(() => {
    const dialog = dialogRef.current
    const targetGithub = activeGithub
    if (!dialog || !targetGithub) return

    const restoreFocus = () => {
      const trigger = triggerRefs.current.get(targetGithub)
      trigger?.focus({ preventScroll: true })
    }

    const commitClose = () => {
      if (dialog.open) {
        dialog.close()
      }
      flushSync(() => {
        setActiveGithub(null)
        setMorphingGithub(targetGithub)
      })
    }

    if (!canUseViewTransition()) {
      if (dialog.open) {
        dialog.close()
      }
      setActiveGithub(null)
      setMorphingGithub(null)
      requestAnimationFrame(restoreFocus)
      return
    }

    const transition = document.startViewTransition(() => {
      commitClose()
    })
    activeTransitionRef.current = transition

    transition.updateCallbackDone
      .then(() => restoreFocus())
      .catch(() => {})

    transition.finished
      .catch(() => {})
      .finally(() => {
        if (activeTransitionRef.current === transition) {
          activeTransitionRef.current = null
        }
        setMorphingGithub(null)
        restoreFocus()
      })
  }, [activeGithub])

  const stepMember = useCallback(
    (delta) => {
      if (activeIndex < 0) return
      const nextIndex = (activeIndex + delta + TEAM_MEMBERS.length) % TEAM_MEMBERS.length
      setActiveGithub(TEAM_MEMBERS[nextIndex].github)
    },
    [activeIndex],
  )

  useEffect(() => {
    if (!activeMember) return undefined

    const handleKeyDown = (event) => {
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        stepMember(1)
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        stepMember(-1)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [activeMember, stepMember])

  return (
    <>
      <div className="team-grid">
        {TEAM_MEMBERS.map((member) => {
          const isMorphTarget = morphingGithub === member.github
          const isHiddenBehindDossier = activeGithub === member.github

          return (
            <article
              className={`team-card${isMorphTarget ? ' is-morph-target' : ''}${isHiddenBehindDossier ? ' is-open-source' : ''}`}
              key={member.github}
            >
              <button
                type="button"
                ref={(node) => {
                  if (node) triggerRefs.current.set(member.github, node)
                  else triggerRefs.current.delete(member.github)
                }}
                className="team-card-trigger"
                onClick={() => openMember(member.github)}
                aria-haspopup="dialog"
                aria-expanded={isHiddenBehindDossier}
                aria-label={`Conferir contribuições de ${member.name}`}
              >
                <div className="team-pic-ring">
                  <img
                    src={member.foto}
                    alt={member.name}
                    className="team-pic"
                    loading="lazy"
                  />
                </div>

                <h3 className="team-name">{member.name}</h3>

                <span className="team-contrib-pill">
                  <span>Ver perfil</span>
                  <span className="material-symbols-outlined team-expand-icon" aria-hidden="true">
                    arrow_outward
                  </span>
                </span>
              </button>

              <div className="team-links">
                <a
                  href={`https://github.com/${member.github}`}
                  target="_blank"
                  rel="noreferrer"
                  className="team-link-item"
                >
                  <GitHubIcon />
                  <span>@{member.github}</span>
                </a>
                <a
                  href={`mailto:${member.email}`}
                  className="team-link-item"
                >
                  <span className="material-symbols-outlined team-link-icon" aria-hidden="true">
                    mail
                  </span>
                  <span>{member.email}</span>
                </a>
              </div>
            </article>
          )
        })}
      </div>

      <dialog
        ref={dialogRef}
        className="team-dossier-dialog"
        aria-labelledby="team-dossier-name"
        aria-describedby="team-dossier-summary"
        onCancel={(event) => {
          event.preventDefault()
          closeDossier()
        }}
        onClick={(event) => {
          if (event.target === dialogRef.current) {
            closeDossier()
          }
        }}
      >
        {activeMember && (
          <div className="team-dossier-surface">
            <HalftoneCorner discipline={activeMember.discipline} variant="dossier" />

            <header className="team-dossier-header">
              <div className="team-dossier-identity">
                <div className="team-dossier-avatar-ring">
                  <img
                    src={activeMember.foto}
                    alt={activeMember.name}
                    className="team-dossier-avatar"
                  />
                </div>
                <div className="team-dossier-title-group">
                  <h3 id="team-dossier-name" className="team-dossier-name">
                    {activeMember.name}
                  </h3>
                  <div className="team-dossier-badges">
                    {activeMember.leadershipRole && (
                      <span className="team-role team-role--leadership">
                        <span className="material-symbols-outlined team-role-icon" aria-hidden="true">
                          {activeMember.leadershipIcon}
                        </span>
                        {activeMember.leadershipRole}
                      </span>
                    )}
                    <span className="team-role team-role--dossier">
                      <span className="material-symbols-outlined team-role-icon" aria-hidden="true">
                        {activeMember.roleIcon}
                      </span>
                      {activeMember.role}
                    </span>
                  </div>
                </div>
              </div>

              <button
                ref={closeButtonRef}
                type="button"
                className="team-dossier-close"
                onClick={closeDossier}
                aria-label="Fechar detalhes do integrante"
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  close
                </span>
              </button>
            </header>

            <div className="team-dossier-body" key={activeMember.github}>
              <p id="team-dossier-summary" className="team-dossier-summary">
                {activeMember.summary}
              </p>

              <div className="team-dossier-tracks">
                {activeMember.tracks.map((track, trackIdx) => (
                  <section className="team-dossier-track" key={track.title}>
                    <h4 className="team-dossier-track-title">
                      <span className="material-symbols-outlined" aria-hidden="true">
                        {track.icon}
                      </span>
                      {track.title}
                    </h4>
                    <ul className="team-dossier-skills">
                      {track.skills.map((skill, skillIdx) => (
                        <li
                          key={skill}
                          className="team-dossier-skill"
                          style={{ '--stagger': trackIdx * 4 + skillIdx }}
                        >
                          <span className="team-skill-dot" aria-hidden="true" />
                          <span>{skill}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            </div>

            <footer className="team-dossier-footer">
              <div className="team-dossier-contacts">
                <a
                  href={`https://github.com/${activeMember.github}`}
                  target="_blank"
                  rel="noreferrer"
                  className="team-dossier-contact-link"
                >
                  <GitHubIcon />
                  <span>@{activeMember.github}</span>
                </a>
                <a
                  href={`mailto:${activeMember.email}`}
                  className="team-dossier-contact-link"
                >
                  <span className="material-symbols-outlined team-link-icon" aria-hidden="true">
                    mail
                  </span>
                  <span>{activeMember.email}</span>
                </a>
              </div>

              <nav className="team-dossier-switcher" aria-label="Alternar integrante da equipe">
                <button
                  type="button"
                  className="team-dossier-nav-btn"
                  onClick={() => stepMember(-1)}
                  aria-label="Integrante anterior"
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    chevron_left
                  </span>
                </button>

                <div className="team-dossier-roster">
                  {TEAM_MEMBERS.map((member) => {
                    const isCurrent = member.github === activeMember.github
                    return (
                      <button
                        key={member.github}
                        type="button"
                        className={`team-dossier-roster-btn${isCurrent ? ' is-active' : ''}`}
                        onClick={() => setActiveGithub(member.github)}
                        aria-label={`Ver ${member.name}`}
                        aria-current={isCurrent ? 'true' : undefined}
                        title={member.name}
                      >
                        <img src={member.foto} alt="" aria-hidden="true" />
                      </button>
                    )
                  })}
                </div>

                <button
                  type="button"
                  className="team-dossier-nav-btn"
                  onClick={() => stepMember(1)}
                  aria-label="Próximo integrante"
                >
                  <span className="material-symbols-outlined" aria-hidden="true">
                    chevron_right
                  </span>
                </button>
              </nav>
            </footer>
          </div>
        )}
      </dialog>
    </>
  )
}
