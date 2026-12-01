import { useState, useEffect } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from './contexts/AuthContext'
import { eventsApi } from './lib/api'
import { getStoredTheme, setStoredTheme } from './lib/preferences'
import HomeHero from './components/HomeHero'
import NavBar from './components/NavBar'
import AuthDialog from './components/AuthDialog'
import TeamShowcase from './components/TeamShowcase'
import './styles/global.css'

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

  // Sincroniza a classe do body com o tema persistido
  useEffect(() => {
    setStoredTheme(theme);
  }, [theme])

  const toggleTheme = () => setTheme(t => t === 'dark' ? 'light' : 'dark')
  // ............................
  // RENDER
  // ............................
  return (
    <>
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

        <HomeHero theme={theme} onEnter={() => navigate('/eventos')} label={user ? `Entrar como ${profile?.nome_completo?.split(' ')[0] || user.user_metadata?.nome_completo?.split(' ')[0] || user.user_metadata?.full_name?.split(' ')[0] || user.user_metadata?.name?.split(' ')[0] || 'você'}` : 'Entrar como convidado'} />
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

            <TeamShowcase />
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
