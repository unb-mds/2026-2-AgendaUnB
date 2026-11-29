import { useState, useEffect, useRef } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from './contexts/AuthContext'
import { eventsApi } from './lib/api'
import { getStoredTheme, setStoredTheme } from './lib/preferences'
import NavBar from './components/NavBar'
import AuthDialog from './components/AuthDialog'
import './styles/global.css'

// ............................
// Dados da equipe
// ............................
const teamMembers = [
  {
    name: 'Thomas Araujo',
    role: 'Frontend',
    github: 'thomas4ugust0',
    email: 'thomasgusto12@gmail.com',
    foto: 'https://github.com/thomas4ugust0.png'
  },
  {
    name: 'Heitor Monteiro',
    role: 'Backend',
    github: 'heitormontt',
    email: 'heitormont.unb@gmail.com',
    foto: 'https://github.com/heitormontt.png'
  },
  {
    name: 'Luis Davi',
    role: 'Banco de Dados',
    github: 'pontesluis',
    email: 'pontesluis1912@gmail.com',
    foto: 'https://github.com/pontesluis.png'
  },
    {
    name: 'Gabriel Escramin',
    role: 'Frontend',
    github: 'Bielziin07', 
    email: 'escramingabriel@gmail.com',
    foto: 'https://github.com/Bielziin07.png'
  },
  {
    name: 'Thomaz Marra',
    role: 'Backend',
    github: 'marrathomaz',
    email: 'marrathomaz05@gmail.com',
    foto: 'https://github.com/marrathomaz.png'
  },
  {
    name: 'Felipe Duque',
    role: 'Banco de Dados',
    github: 'felipecduque7',
    email: 'felipecoutoduque07@gmail.com',
    foto: 'https://github.com/felipecduque7.png'
  },

]

// ............................
// Componente principal
// ............................
export default function App() {
  const navigate = useNavigate();
  const { hash, key: locationKey } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const authIntent = searchParams.get('auth');
  const { user, profile } = useAuth();
  const [authMode, setAuthMode] = useState(null);
  const [accountDeletedBanner, setAccountDeletedBanner] = useState(() => searchParams.get('conta') === 'excluida');
  const [theme, setTheme] = useState(() => getStoredTheme());

  useEffect(() => {
    if (['login', 'signup', 'recover', 'confirm'].includes(authIntent)) setAuthMode(authIntent);
  }, [authIntent]);

  useEffect(() => {
    if (searchParams.get('conta') === 'excluida') {
      setAccountDeletedBanner(true);
      const next = new URLSearchParams(searchParams);
      next.delete('conta');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    void eventsApi.prefetchPublic();
  }, []);

  useEffect(() => {
    if (!hash) return undefined;
    const target = document.getElementById(hash.slice(1));
    if (!target) return undefined;
    const prefersReduced = typeof window !== 'undefined'
      && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const frame = requestAnimationFrame(() => {
      target.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [hash, locationKey]);

  const heroRef = useRef(null)
  const videoRef = useRef(null)

  // Sincroniza a classe do body com o tema persistido
  useEffect(() => {
    setStoredTheme(theme);
  }, [theme])

  const toggleTheme = () => setTheme(t => t === 'dark' ? 'light' : 'dark')
  // Quando sair da tela, o video para
  useEffect(() => {
    const video = videoRef.current;
    const hero = heroRef.current;
    
    if (!video || !hero) return;

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        video.play().catch(() => {}); // Retoma se estiver na tela
      } else {
        video.pause(); // Pausa quando some
      }
    }, { 
      // 0 significa que quando 1 pixel entrar na tela ele dispara,
      // e assim que 100% sumir, dispara também.
      threshold: 0 
    });

    observer.observe(hero);

    return () => observer.disconnect();
  }, [theme]); // Depende do theme pois a tag de vídeo é recriada na troca de tema

  // ............................
  // RENDER
  // ............................
  return (
    <>
      <div style={{ position:'fixed', inset:0, zIndex:0, pointerEvents:'none' }}>
        <video
          className="hero-video"
          ref={videoRef}
          key={theme} /* Fazer o react a remontar a tag quando o tema mudar, pra recarregar a source certa */
          autoPlay loop muted playsInline
          style={{ width:'100%', height:'100%', objectFit:'cover', display:'block' }}
        >
          <source src={`/shaderopt-${theme}.webm`} type="video/webm" />
        </video>
      </div>

      <NavBar 
        pageType="home" 
        isDark={theme === 'dark'} 
        toggleTheme={toggleTheme} 
        onLoginClick={() => setAuthMode('login')}
        onCreateAccountClick={() => setAuthMode('signup')}
      />

        {authMode && <AuthDialog mode={authMode} setMode={setAuthMode} />}

        {accountDeletedBanner && (
          <output className="account-deleted-banner">
            <p>
              Sua conta foi excluída da Agenda UnB. Eventos já exportados permanecem na agenda “Agenda UnB” da sua conta Google até serem removidos lá.
            </p>
            <button type="button" className="manage-button" onClick={() => setAccountDeletedBanner(false)}>
              Fechar
            </button>
          </output>
        )}

        {/* HERO */}
        <section 
          ref={heroRef}
          style={{
          minHeight:'100vh', display:'flex', flexDirection:'column',
          alignItems:'center', justifyContent:'center', position:'relative',
          textAlign:'center', padding:'0 1.5rem',
        }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', textAlign: 'left', width: 'fit-content', maxWidth: '100%', marginBottom: '2.5rem' }}>
            <p style={{
              fontFamily:"'Orbitron',sans-serif", fontWeight:300, fontSize:'0.95rem',
              color: theme === 'dark' ? 'rgb(255, 255, 255)' : '#1a1a2e', letterSpacing:'0.2em', textTransform:'uppercase',
              marginBottom:'0.6rem',
            }}>
              Sejam bem-vindos ao
            </p>

            <h1 style={{
              fontFamily:"'Orbitron',sans-serif", fontSize:'clamp(2.8rem,8vw,6.5rem)',
              fontWeight:800, letterSpacing:'0.1em', lineHeight:1,
              textTransform:'uppercase',
              color: theme === 'dark' ? '#fff' : '#1a1a2e',
              textShadow: theme === 'dark'
                ? '0 0 30px rgba(0, 140, 255, 0.12), 0 0 80px rgba(0,139,255,0.15)'
                : '0 0 30px rgba(0, 140, 255, 0.07)',
              margin:0,
            }}>
              AGENDA UNB
            </h1>
          </div>

          {/* Botão Login */}
          <button
            onClick={() => navigate('/eventos')}
            style={{
              cursor:'pointer', display:'flex', alignItems:'center', gap:'12px',
              padding:'13px 30px', borderRadius:'999px',
              border:'1px solid rgba(0,139,255,0.35)',
              background: theme === 'dark' ? 'rgba(0,20,50,0.4)' : 'rgba(255,255,255,0.85)',
              backdropFilter:'blur(14px)',
              WebkitBackdropFilter:'blur(14px)',
              color: theme === 'dark' ? '#fff' : '#1a1a2e',
              fontFamily:"'Inter',sans-serif", fontWeight:500,
              fontSize:'1rem', transition:'all .3s ease',
              boxShadow: theme === 'dark' ? '0 4px 24px rgba(0,139,255,0.15)' : '0 4px 24px rgba(0,0,0,0.08)',
            }}
            onMouseOver={e => {
              e.currentTarget.style.background = theme === 'dark' ? 'rgba(0,60,120,0.55)' : 'rgba(0,139,255,0.1)'
              e.currentTarget.style.borderColor='rgba(0,139,255,0.6)'
              e.currentTarget.style.transform='translateY(-2px)'
            }}
            onFocus={e => {
              e.currentTarget.style.background = theme === 'dark' ? 'rgba(0,60,120,0.55)' : 'rgba(0,139,255,0.1)'
              e.currentTarget.style.borderColor='rgba(0,139,255,0.6)'
              e.currentTarget.style.transform='translateY(-2px)'
            }}
            onMouseOut={e => {
              e.currentTarget.style.background = theme === 'dark' ? 'rgba(0,20,50,0.4)' : 'rgba(255,255,255,0.85)'
              e.currentTarget.style.borderColor='rgba(0,139,255,0.35)'
              e.currentTarget.style.transform='translateY(0)'
            }}
            onBlur={e => {
              e.currentTarget.style.background = theme === 'dark' ? 'rgba(0,20,50,0.4)' : 'rgba(255,255,255,0.85)'
              e.currentTarget.style.borderColor='rgba(0,139,255,0.35)'
              e.currentTarget.style.transform='translateY(0)'
            }}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
            {user ? `Entrar como ${profile?.nome_completo?.split(' ')[0] || user.user_metadata?.nome_completo?.split(' ')[0] || user.user_metadata?.full_name?.split(' ')[0] || user.user_metadata?.name?.split(' ')[0] || 'você'}` : 'Entrar como convidado'}
          </button>

          <div className="scroll-hint">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 5v14M19 12l-7 7-7-7"/></svg>
          </div>
        </section>
        <div style={{
          height:'140px',
          background: theme === 'dark'
            ? 'linear-gradient(to bottom, transparent 0%, #050508 100%)'
            : 'linear-gradient(to bottom, transparent 0%, #f5f6fa 100%)',
          position:'relative', zIndex:2, marginTop:'-140px',
        }}/>
        <div style={{ background: theme === 'dark' ? '#050508' : '#f5f6fa', position:'relative', zIndex:2, isolation:'isolate' }}>

          {/* Funcionalidades */}
          <section id="eventos" className="section">
            <div className="section-label">Funcionalidades</div>
            <h2 className="section-h2">Organize seus estudos</h2>
            <p className="section-sub">No Agenda UnB você pode visualizar desde datas acadêmicas importantes para você até os eventos mais recentes da UnB.</p>

            <div className="feat-grid">
              <div className="feat">
                <div className="feat-icon"><span className="material-symbols-outlined">calendar_month</span></div>
                <h3>Agenda Unificada</h3>
                <p>Visualize todos os eventos do campus em um único calendário inteligente, filtrável por categoria, data e instituto.</p>
              </div>
              <div className="feat">
                <div className="feat-icon"><span className="material-symbols-outlined">edit_calendar</span></div>
                <h3>Submissão de Eventos</h3>
                <p>Usuários logados podem submeter novos eventos. Aqui você pode deixar todo mundo sabendo sobre eles.</p>
              </div>
              <div className="feat">
                <div className="feat-icon"><span className="material-symbols-outlined">upload_file</span></div>
                <h3>Planos de Ensino</h3>
                <p>Envie múltiplos planos de ensino nos formatos PDF ou em texto bruto e deixe o sistema processar automaticamente.</p>
              </div>
              <div className="feat">
                <div className="feat-icon"><span className="material-symbols-outlined">admin_panel_settings</span></div>
                <h3>Moderação</h3>
                <p>Administradores controlam as submissões antes da publicação, garantindo a qualidade do conteúdo na agenda.</p>
              </div>
              <div className="feat">
                <div className="feat-icon"><span className="material-symbols-outlined">sync</span></div>
                <h3>Importação Automática</h3>
                <p>Coleta e atualiza eventos institucionais diretamente do portal oficial Agenda UnB Notícias.</p>
              </div>
              <div className="feat">
                <div className="feat-icon"><span className="material-symbols-outlined">how_to_reg</span></div>
                <h3>Inscrição Direta</h3>
                <p>Inscreva-se em eventos através da plataforma com apenas um clique, usando os links externos.</p>
              </div>
              </div>
          </section>

          <div className="divider"/>

          {/* Sobre */}
          <section id="organizer" className="section">
            <div className="section-label">Sobre o projeto</div>
            <h2 className="section-h2">Tudo o que acontece no campus</h2>
            <p className="section-sub">Uma solução que criamos do zero para organizar eventos relevantes pra você.</p>

            <div className="about-container">
              <div className="about-card">
                <h3>O que é o Agenda UnB?</h3>
                <p>O Agenda UnB é um projeto desenvolvido na matéria de Métodos de Desenvolvimento de Software da Universidade de Brasília, feito para centralizar todos os eventos dos campi da universidade em um único lugar, facilitando a organização e o acesso a informações importantes.</p>
                  <br></br>
                <p>Fizemos um sistema que visa ir além de um calendário colaborativo, mas que também se integra com um organizador acadêmico inteligente. Assim, a plataforma permite que os estudantes façam o upload de seus planos de ensino, extraindo automaticamente as datas de provas,
                   trabalhos e seminários. Essas informações são alocadas em um calendário privado e editável, que melhora a experiência do aluno ao se organizar para suas atividades acadêmicas. Desse modo, nossa aplicação une a vida social do campus e a gestão da rotina de estudos em um único lugar.</p>             
               </div>
            </div>
          </section>

          <div className="divider"/>

          {/* EQUIPE */}
          <section id="equipe" className="section">
            <div className="section-label">Quem somos</div>
            <h2 className="section-h2">A Equipe</h2>
            <p className="section-sub">O time que está tirando a Agenda UnB do papel.</p>

            <div className="team-grid">
              {teamMembers.map(m => (
                <div className="team-card" key={m.name}>
                  <div className="team-pic-ring">
                    <img 
                        src={m.foto} 
                        alt={m.name} 
                        className="team-pic" 
                        style={{ objectFit: 'cover', width: '100%', height: '100%', borderRadius: '50%' }}
  />
                  </div>
                  <div className="team-name">{m.name}</div>
                  <div className="team-role">{m.role}</div>
                  
                  <div className="team-links">
                    <a
                      href={`https://github.com/${m.github}`}
                      target="_blank"
                      rel="noreferrer"
                      className="team-link-item"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z"/>
                      </svg>
                      @{m.github}
                    </a>
                    <a
                      href={`mailto:${m.email}`}
                      className="team-link-item"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/>
                        <polyline points="22,6 12,13 2,6"/>
                      </svg>
                      {m.email}
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Footer */}
          <footer className="footer">
            <img src="/Marca-UnB.png" alt="Logo UnB" style={{ width:'70px', marginBottom:'1rem', opacity:0.5, filter: theme === 'light' ? 'invert(1)' : 'none' }}/>
            <p>Agenda UnB - Universidade de Brasília 🄯 2026</p>
            <nav className="legal-links" aria-label="Informações legais"><a href="/privacidade.html">Política de Privacidade</a> · <a href="/termos.html">Termos de Uso</a></nav>
          </footer>

        </div>
    </> 
  )
}
