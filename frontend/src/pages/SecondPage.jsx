import CustomSelect from '../components/CustomSelect';
import GoogleCalendarConnection from '../components/GoogleCalendarConnection';
import { useState, useMemo, useRef, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { eventsApi, toApiEvent, toUiEvent } from '../lib/api';
import { formatEventSchedule } from '../lib/calendar';
import { buildEventSearchIndex, normalizeEventSearch, searchIndexedEvents } from '../lib/eventSearch';
import {
  clearStoredEventFilters,
  getStoredEventFilters,
  getStoredTheme,
  setStoredEventFilters,
  setStoredTheme,
} from '../lib/preferences';
import NavBar from '../components/NavBar';
import EventCalendar from '../components/EventCalendar';
import EventsLoading from '../components/EventsLoading';
import { Feedback, Icon, Modal } from '../components/ManagementUI';

const DEFAULT_CATEGORIES = ['Acadêmico', 'Cultura', 'Esporte', 'Extensão', 'Lazer', 'Comunicado', 'Reunião'];

const UNB_CAMPUSES = [
  { label: 'Darcy Ribeiro', value: 'Darcy Ribeiro (Plano Piloto)' },
  { label: 'FCTE - Gama', value: 'Faculdade do Gama (FCTE)' },
  { label: 'FCTS - Ceilândia', value: 'Faculdade de Ceilândia (FCTS)' },
  { label: 'FUP - Planaltina', value: 'Faculdade de Planaltina (FUP)' },
  { label: 'FAL', value: 'Fazenda Água Limpa (FAL)' },
];

function EventError({ message, compact = false, onRetry = null }) {
  const needsAccount = message.includes('Entre na sua conta');
  return <div role="alert" className={`event-error${needsAccount ? ' event-error-auth' : ''}${compact ? ' event-error-compact' : ''}`}>
    <p>{message}</p>
    <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginLeft: 'auto', flexWrap: 'wrap' }}>
      {onRetry && (
        <button type="button" className="manage-button" onClick={onRetry}>
          Tentar novamente
        </button>
      )}
      {needsAccount && <Link className="event-error-signup" to="/?auth=signup">Criar conta</Link>}
    </div>
  </div>;
}

const CustomDatePicker = ({ value, onChange, placeholder, dropUp = false, className, wrapperWidth = '100%', ariaLabel }) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);
  const [viewDate, setViewDate] = useState(() => value ? new Date(`${value}T12:00:00`) : new Date());

  useEffect(() => {
    if (value) {
      const next = new Date(`${value}T12:00:00`);
      if (!Number.isNaN(next.getTime())) setViewDate(next);
    }
  }, [value]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const daysInMonth = new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 0).getDate();
  const startDay = new Date(viewDate.getFullYear(), viewDate.getMonth(), 1).getDay();

  const emptyDays = Array.from({ length: startDay }, (_, idx) => ({
    key: `empty-${viewDate.getFullYear()}-${viewDate.getMonth()}-${idx}`,
    day: null,
  }));
  const monthDays = Array.from({ length: daysInMonth }, (_, idx) => {
    const dayNumber = idx + 1;
    return {
      key: `day-${viewDate.getFullYear()}-${viewDate.getMonth()}-${dayNumber}`,
      day: dayNumber,
    };
  });
  const days = emptyDays.concat(monthDays);
  const weekDays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

  const handleSelectDate = (d) => {
    if (!d) return;
    const yyyy = viewDate.getFullYear();
    const mm = String(viewDate.getMonth() + 1).padStart(2, '0');
    const dd = String(d).padStart(2, '0');
    onChange(`${yyyy}-${mm}-${dd}`);
    setIsOpen(false);
  };

  const changeMonth = (e, offset) => {
    e.stopPropagation();
    setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() + offset, 1));
  };

  const displayValue = value ? value.split('-').reverse().join('/') : '';

  return (
    <div ref={containerRef} onKeyDownCapture={e => {
      if (isOpen && e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation(); setIsOpen(false);
        containerRef.current?.querySelector('.custom-input, .filter-pill')?.focus();
      }
    }} className="custom-date-picker" style={{ position: 'relative', width: wrapperWidth, zIndex: isOpen ? 1000 : 1 }}>
      <button
        type="button"
        className={`${className || 'custom-input'}${value ? ' has-selection' : ''}`}
        aria-expanded={isOpen} aria-label={ariaLabel || placeholder}
        onClick={() => setIsOpen(!isOpen)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px',
          cursor: 'pointer', userSelect: 'none', textAlign: 'left'
        }}
      >
        <span style={{ color: value ? 'inherit' : 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {displayValue || placeholder}
        </span>
        <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '1.1rem', color: 'var(--text-muted)', flexShrink: 0 }}>calendar_today</span>
      </button>

      {isOpen && (
        <div className="custom-picker-popup" style={{
          top: dropUp ? 'auto' : 'calc(100% + 8px)', bottom: dropUp ? 'calc(100% + 8px)' : 'auto',
          width: '280px', padding: '16px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <button type="button" aria-label="Mês anterior" onClick={(e) => changeMonth(e, -1)} style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', padding: '4px', display: 'flex' }}>
              <span className="material-symbols-outlined" aria-hidden="true">chevron_left</span>
            </button>
            <span style={{ fontWeight: 'bold', textTransform: 'capitalize' }}>
              {viewDate.toLocaleString('pt-BR', { month: 'long', year: 'numeric' })}
            </span>
            <button type="button" aria-label="Próximo mês" onClick={(e) => changeMonth(e, 1)} style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', padding: '4px', display: 'flex' }}>
              <span className="material-symbols-outlined" aria-hidden="true">chevron_right</span>
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '4px', textAlign: 'center', marginBottom: '8px' }}>
            {weekDays.map(wd => <span key={wd} style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 'bold' }}>{wd}</span>)}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '4px' }}>
            {days.map(({ key, day: d }) => {
              const isSelected = value && d && value === `${viewDate.getFullYear()}-${String(viewDate.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
              const isToday = !value && d === new Date().getDate() && viewDate.getMonth() === new Date().getMonth() && viewDate.getFullYear() === new Date().getFullYear();

              let classes = 'custom-picker-option';
              if (isSelected) classes += ' active';

              if (!d) {
                return <div key={key} aria-hidden="true" style={{ height: '32px' }} />;
              }

              return (
                <button
                  type="button"
                  key={key}
                  className={classes}
                  aria-label={`${d}/${viewDate.getMonth() + 1}/${viewDate.getFullYear()}`}
                  onClick={() => handleSelectDate(d)}
                  style={{
                    height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                    borderRadius: '8px', cursor: 'pointer', padding: 0,
                    background: isSelected ? undefined : 'transparent',
                    color: isSelected ? undefined : 'inherit',
                    border: isToday && !isSelected ? '1px solid var(--accent-color)' : '1px solid transparent'
                  }}
                >
                  {d}
                </button>
              );
            })}
          </div>
          {value && (
            <button
              type="button"
              onClick={() => { onChange(''); setIsOpen(false); }}
              style={{
                marginTop: '10px', width: '100%', padding: '6px', borderRadius: '8px',
                border: '1px solid var(--border-color)', background: 'transparent',
                color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600
              }}
            >
              Limpar data
            </button>
          )}
        </div>
      )}
    </div>
  );
};

const CustomTimePicker = ({ value, onChange, placeholder, dropUp = false, className }) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);
  const hourRef = useRef(null);
  const minRef = useRef(null);

  const [tempHour, setTempHour] = useState('12');
  const [tempMin, setTempMin] = useState('00');

  useEffect(() => {
    if (value) {
      const [h, m] = value.split(':');
      if (h) setTempHour(h);
      if (m) setTempMin(m);
    }
  }, [value, isOpen]);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        hourRef.current?.scrollIntoView({ block: 'center' });
        minRef.current?.scrollIntoView({ block: 'center' });
      }, 10);
    }
  }, [isOpen]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const hours = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
  const minutes = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

  const handleHourClick = (h) => {
    setTempHour(h);
    onChange(`${h}:${tempMin}`);
  };

  const handleMinClick = (m) => {
    setTempMin(m);
    onChange(`${tempHour}:${m}`);
  };

  const hideScrollbarStyle = {
    msOverflowStyle: 'none',
    scrollbarWidth: 'none',
  };

  return (
    <div ref={containerRef} onKeyDownCapture={e => {
      if (isOpen && e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation(); setIsOpen(false);
        containerRef.current?.querySelector('.custom-input')?.focus();
      }
    }} style={{ position: 'relative', width: '100%', zIndex: isOpen ? 1000 : 1 }}>
      <button
        type="button"
        className={className || 'custom-input'}
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          cursor: 'pointer', userSelect: 'none'
        }}
      >
        <span style={{ color: value ? 'inherit' : 'var(--text-muted)' }}>{value || placeholder}</span>
        <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '1.2rem', color: 'var(--text-muted)' }}>schedule</span>
      </button>

      {isOpen && (
        <div className="custom-picker-popup" style={{
          top: dropUp ? 'auto' : 'calc(100% + 8px)', bottom: dropUp ? 'calc(100% + 8px)' : 'auto',
          width: '240px', padding: '0', overflow: 'hidden'
        }}>
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
            padding: '14px 16px', borderBottom: '1px solid var(--border-color)',
            background: 'rgba(0, 139, 255, 0.08)'
          }}>
            <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '1.1rem', color: 'var(--text-color)' }}>schedule</span>
            <span style={{ fontWeight: 700, fontSize: '0.85rem', letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--text-color)' }}>
              Selecione o horário
            </span>
          </div>

          <div style={{
            display: 'flex', justifyContent: 'space-around', padding: '10px 16px 6px',
            fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-muted)'
          }}>
            <span>Hora</span>
            <span>Minuto</span>
          </div>

          <div style={{ display: 'flex', gap: '0', height: '220px', padding: '4px 12px 12px' }}>
            <div className="time-picker-col" style={{
              flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '3px',
              paddingRight: '6px', ...hideScrollbarStyle
            }}>
              {hours.map(h => (
                <button
                  type="button"
                  key={h} ref={tempHour === h ? hourRef : null}
                  aria-label={`Hora ${h}`}
                  onClick={() => handleHourClick(h)}
                  className={`time-picker-item${tempHour === h ? ' is-selected' : ''}`}
                >
                  {h}
                </button>
              ))}
            </div>

            <div style={{
              width: '1px', margin: '8px 0',
              background: 'var(--border-color)',
              borderRadius: '2px'
            }}></div>

            <div className="time-picker-col" style={{
              flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '3px',
              paddingLeft: '6px', ...hideScrollbarStyle
            }}>
              {minutes.map(m => (
                <button
                  type="button"
                  key={m} ref={tempMin === m ? minRef : null}
                  aria-label={`Minuto ${m}`}
                  onClick={() => handleMinClick(m)}
                  className={`time-picker-item${tempMin === m ? ' is-selected' : ''}`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function getAreaIcon(areaName) {
  switch (areaName) {
    case 'Acadêmico': return 'school';
    case 'Cultura': return 'palette';
    case 'Esporte': return 'sports_soccer';
    case 'Extensão': return 'groups';
    case 'Lazer': return 'celebration';
    case 'Comunicado': return 'campaign';
    case 'Reunião': return 'forum';
    default: return 'event';
  }
}

function EventCardItem({
  evento,
  visaoEventos,
  canManagePublic,
  textColor,
  onOpen,
  onEdit,
  onRemove,
}) {
  const canEdit = visaoEventos === 'MEUS'
    ? Boolean(evento.criadoPorMim)
    : canManagePublic;
  const canRemove = visaoEventos === 'MEUS'
    ? (evento.criadoPorMim || evento.salvoNaAgenda)
    : canManagePublic;

  return (
    <article className="event-card">
      <button
        type="button"
        className="event-card-open"
        aria-label={`Abrir detalhes de ${evento.titulo}`}
        onClick={() => onOpen(evento)}
      >
        <div className="event-card-icon">
          <span className="material-symbols-outlined" aria-hidden="true" style={{ color: textColor }}>
            {getAreaIcon(evento.area)}
          </span>
        </div>

        <div className="event-card-body">
          <h3 className="event-card-title">{evento.titulo}</h3>
          <div className="event-card-date">
            {formatEventSchedule(evento) || `${evento.data} · ${evento.horario}`}
          </div>
          {evento.descricao && (
            <p className="event-card-desc">{evento.descricao}</p>
          )}
          <div className="event-card-footer">
            {visaoEventos === 'MEUS' && evento.criadoPorMim && (
              <span className="event-tag event-tag--personal">Compromisso privado</span>
            )}
            {evento.salvoNaAgenda && (
              <span className="event-tag event-tag--saved">Público salvo</span>
            )}
            {evento.fonteUrl && (
              <span className="event-tag" title="Fonte: Agenda UnB Notícias">
                <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '0.9rem', flexShrink: 0 }}>newspaper</span>
                <span className="event-tag-text">UnB Notícias</span>
              </span>
            )}
            {evento.campus && (
              <span className="event-tag">
                <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '0.9rem', flexShrink: 0 }}>location_on</span>
                <span className="event-tag-text">{evento.campus}</span>
              </span>
            )}
            {evento.local && (
              <span className="event-tag">
                <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '0.9rem', flexShrink: 0 }}>meeting_room</span>
                <span className="event-tag-text">{evento.local}</span>
              </span>
            )}
          </div>
        </div>
      </button>

      {(canEdit || canRemove) && (
        <div
          style={{ position: 'absolute', top: '9px', right: '10px', display: 'flex', gap: '6px' }}
        >
          {canEdit && (
            <button
              type="button"
              onClick={() => onEdit(evento)}
              title="Editar evento"
              aria-label={`Editar ${evento.titulo}`}
              className="event-card-delete"
              style={{ position: 'static' }}
            >
              <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '1.1rem' }}>edit</span>
            </button>
          )}
          {canRemove && (
            <button
              type="button"
              onClick={() => onRemove(evento)}
              title={evento.salvoNaAgenda ? 'Remover dos meus eventos' : 'Excluir evento'}
              aria-label={evento.salvoNaAgenda ? `Remover ${evento.titulo} dos meus eventos` : `Excluir ${evento.titulo}`}
              className="event-card-delete"
              style={{ position: 'static' }}
            >
              <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '1.1rem' }}>{evento.salvoNaAgenda ? 'bookmark_remove' : 'delete'}</span>
            </button>
          )}
        </div>
      )}
    </article>
  );
}

const TURNO_OPTIONS = [
  { label: 'Matutino (06h - 12h)', value: 'Matutino' },
  { label: 'Vespertino (12h - 18h)', value: 'Vespertino' },
  { label: 'Noturno (18h - 06h)', value: 'Noturno' },
  { label: 'Dia inteiro', value: 'Dia inteiro' },
];

function resolveInitialVisao(urlAba, savedVisao) {
  if (urlAba === 'meus') return 'MEUS';
  if (urlAba === 'publicos') return 'Públicos';
  return savedVisao;
}

function buildVisibilityOptions({ eventoEmEdicao, editingPublic, isProfessor, isAdmin, profile }) {
  if (eventoEmEdicao) {
    return [editingPublic ? { label: 'Público', value: 'Público' } : { label: 'Apenas para mim', value: 'Privado' }];
  }
  return [
    ...((isProfessor || isAdmin) ? [{ label: 'Público', value: 'Público' }] : []),
    ...(profile?.papel === 'student' ? [{ label: 'Sugerir evento', value: 'Sugestão' }] : []),
    { label: 'Apenas para mim', value: 'Privado' },
  ];
}

function getTurnoByEvento(evento) {
  if (evento.diaInteiro || evento.horario === 'Dia inteiro') return 'Dia inteiro';
  if (!evento.horario) return null;
  const [hora] = evento.horario.split(':').map(Number);
  if (Number.isNaN(hora)) return null;
  if (hora >= 6 && hora < 12) return 'Matutino';
  if (hora >= 12 && hora < 18) return 'Vespertino';
  return 'Noturno';
}

function validateEventInput({ titulo, data, dataFim, diaInteiro, horario, visibilidade }) {
  const tituloLimpo = titulo.trim();
  if (!tituloLimpo) return 'Informe o título do evento.';
  if (tituloLimpo.length < 3) return 'O título do evento deve ter pelo menos 3 caracteres.';
  if (!data) return 'Selecione uma data de início para o evento.';
  if (dataFim && dataFim < data) return 'A data de término não pode ser anterior à data de início.';
  if (!diaInteiro && !horario) return 'Selecione um horário de início ou marque como dia inteiro.';
  if (!visibilidade) return 'Selecione a visibilidade do evento.';
  return '';
}

function resolveSavedEventMessage({ editingPublic, eventoEmEdicao, visibilidade }) {
  if (editingPublic) return 'Alterações no evento público salvas com sucesso.';
  if (eventoEmEdicao) return 'Alterações no evento salvas com sucesso.';
  return visibilidade === 'Público'
    ? 'Evento público publicado na agenda.'
    : 'Compromisso privado adicionado à sua agenda.';
}

async function fetchMyEventsList() {
  const [personal, saved] = await Promise.all([eventsApi.listPersonal(), eventsApi.listSaved()]);
  return [
    ...personal.map(event => toUiEvent(event, true)),
    ...saved.map(event => ({ ...toUiEvent(event), salvoNaAgenda: true })),
  ].sort((a, b) => `${a.data}T${a.horario}`.localeCompare(`${b.data}T${b.horario}`));
}

function matchesEventFilters(evento, { visaoEventos, filtroArea, filtroCampus, filtroTurno, filtroDataInicio, filtroDataFim }) {
  const matchVisao = visaoEventos === 'Públicos' ? evento.visibilidade === 'Público' : evento.criadoPorMim || evento.salvoNaAgenda;
  if (!matchVisao) return false;
  if (filtroArea.length && !filtroArea.includes(evento.area)) return false;
  if (filtroCampus.length && !filtroCampus.includes(evento.campus)) return false;
  if (filtroTurno.length && !filtroTurno.includes(getTurnoByEvento(evento))) return false;
  const evInicio = evento.data || '';
  const evFim = evento.dataFim || evInicio;
  if (filtroDataInicio && (!evFim || evFim < filtroDataInicio)) return false;
  if (filtroDataFim && (!evInicio || evInicio > filtroDataFim)) return false;
  return true;
}

function resolveEmptyEventsCopy(hasActiveFilters, visaoEventos) {
  if (hasActiveFilters) return 'Nenhum evento corresponde à combinação atual de filtros.';
  return visaoEventos === 'MEUS'
    ? 'Você ainda não possui compromissos pessoais ou eventos salvos na sua agenda.'
    : 'Nenhum evento público cadastrado no momento.';
}

function resolveEventSubmitLabel(savingEvent, eventoEmEdicao, visibilidade) {
  if (savingEvent) return 'Enviando…';
  if (eventoEmEdicao) return 'Salvar alterações';
  return visibilidade === 'Sugestão' ? 'Enviar sugestão' : 'Salvar Evento';
}

function resolveRemovalMessage(visaoEventos, salvoNaAgenda) {
  if (visaoEventos === 'MEUS' && salvoNaAgenda) {
    return 'Este evento público deixará de aparecer na sua agenda pessoal, mas continuará disponível no catálogo público.';
  }
  return visaoEventos === 'MEUS'
    ? 'Este compromisso particular será excluído permanentemente da sua agenda.'
    : 'Este evento público será excluído permanentemente do catálogo para toda a comunidade.';
}

function resolveRemovalConfirmLabel(removendoEvento, salvoNaAgenda) {
  if (removendoEvento) return 'Processando…';
  return salvoNaAgenda ? 'Remover da agenda' : 'Confirmar exclusão';
}

function EventsFiltersBar({
  filtersOpen, searchQuery, onSearchChange, normalizedQuery, filterCount, onToggleFilters,
  user, visaoEventos, onMobileExportTarget, onOpenCreate,
  areasOptions, filtroArea, onFiltroArea, campiOptions, filtroCampus, onFiltroCampus,
  filtroTurno, onFiltroTurno, filtroDataInicio, onFiltroDataInicio, filtroDataFim, onFiltroDataFim,
  hasActiveFilters, onClearFilters,
}) {
  return (
    <div className="events-find">
      <div className="events-search-field">
        <Icon>search</Icon>
        <input
          type="search"
          aria-label="Buscar eventos e comunicados"
          placeholder="Buscar eventos e comunicados"
          className={normalizedQuery ? 'has-selection' : undefined}
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
        />
      </div>
      <button type="button" className="manage-button events-filters-toggle" aria-expanded={filtersOpen}
        aria-controls="event-filters" onClick={onToggleFilters}>
        <Icon>tune</Icon>Filtros
        {filterCount > 0 && (
          <span className="events-filter-count" aria-label={`${filterCount} ${filterCount === 1 ? 'grupo de filtros ativo' : 'grupos de filtros ativos'}`}>
            {filterCount}
          </span>
        )}
      </button>
      {user && visaoEventos === 'MEUS' && <div className="events-export-mobile" ref={onMobileExportTarget} />}
      {user && (
        <button
          type="button"
          className="manage-button primary events-create-button"
          onClick={onOpenCreate}
        >
          <Icon>add</Icon><span>Criar Evento</span>
        </button>
      )}
      <fieldset id="event-filters" className="events-filters-bar" aria-label="Filtros de eventos" data-expanded={filtersOpen}>
        <CustomSelect
          options={areasOptions} value={filtroArea} onChange={onFiltroArea} placeholder="Todas as áreas"
          className="filter-pill" ariaLabel="Filtrar por área" multiple
        />
        <CustomSelect
          options={campiOptions} value={filtroCampus} onChange={onFiltroCampus} placeholder="Qualquer campus"
          className="filter-pill" ariaLabel="Filtrar por campus" multiple
        />
        <CustomSelect
          options={TURNO_OPTIONS} value={filtroTurno} onChange={onFiltroTurno} placeholder="Qualquer turno"
          className="filter-pill" ariaLabel="Filtrar por turno" multiple
        />
        <CustomDatePicker
          value={filtroDataInicio}
          onChange={onFiltroDataInicio}
          placeholder="De (início)"
          className="filter-pill"
          ariaLabel="Filtrar a partir da data"
        />
        <CustomDatePicker
          value={filtroDataFim}
          onChange={onFiltroDataFim}
          placeholder="Até (término)"
          className="filter-pill"
          ariaLabel="Filtrar até a data"
        />

        {hasActiveFilters && (
          <button
            type="button"
            onClick={onClearFilters}
            className="management-text-button events-clear-filters"
          >
            Limpar Filtros
          </button>
        )}
      </fieldset>
    </div>
  );
}

function EventsContentView({
  modoVisualizacao, eventosFiltrados, carregandoEventos, erroEventos, hasActiveFilters,
  onClearFilters, visaoEventos, canManagePublic, textColor, onOpen, onEdit, onRemove,
}) {
  if (modoVisualizacao === 'calendario') {
    return (
      <EventCalendar
        events={eventosFiltrados}
        loading={carregandoEventos}
        error={Boolean(erroEventos)}
        hasActiveFilters={hasActiveFilters}
        onClearFilters={onClearFilters}
      />
    );
  }
  if (carregandoEventos) return <EventsLoading />;
  if (erroEventos) return null;
  if (eventosFiltrados.length === 0) {
    return (
      <div className="empty-state events-empty-state">
        <Icon>event_busy</Icon>
        <h3>Nenhum evento encontrado</h3>
        <p>{resolveEmptyEventsCopy(hasActiveFilters, visaoEventos)}</p>
        {hasActiveFilters && (
          <button type="button" className="manage-button primary" onClick={onClearFilters}>Limpar filtros</button>
        )}
      </div>
    );
  }
  return (
    <div className="events-grid">
      {eventosFiltrados.map((evento) => (
        <EventCardItem
          key={`${evento.visibilidade}-${evento.id}`}
          evento={evento}
          visaoEventos={visaoEventos}
          canManagePublic={canManagePublic(evento)}
          textColor={textColor}
          onOpen={onOpen}
          onEdit={onEdit}
          onRemove={onRemove}
        />
      ))}
    </div>
  );
}

function EventFormModal({
  isOpen, eventoEmEdicao, editingPublic, savingEvent, erroEventos,
  titulo, setTitulo, descricao, setDescricao, diaInteiro, onToggleAllDay,
  data, setData, horario, setHorario, dataFim, setDataFim, horarioFim, setHorarioFim,
  campiOptions, campus, setCampus, areasOptions, area, setArea,
  local, setLocal, visibilidadeOptions, visibilidade, setVisibilidade,
  linkExterno, setLinkExterno, textMuted, borderColor, onClose, onSubmit,
}) {
  if (!isOpen) return null;
  let dialogTitle = 'Novo Evento';
  if (eventoEmEdicao) {
    dialogTitle = editingPublic ? 'Editar Evento Público' : 'Editar Evento Pessoal';
  }
  return (
    <Modal
      className="event-create-dialog"
      title={dialogTitle}
      busy={savingEvent}
      onClose={onClose}
    >
      <form onSubmit={onSubmit} className="modal-form">
        {erroEventos && <EventError message={erroEventos} compact />}

        <div>
          <label htmlFor="event-title" className="modal-label">TÍTULO DO EVENTO *</label>
          <input id="event-title" type="text" required minLength={3} maxLength={200} value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Dê um título breve para o seu evento..." className="custom-input" />
        </div>
        <div>
          <label htmlFor="event-description" className="modal-label">DESCRIÇÃO</label>
          <textarea id="event-description" maxLength={10000} value={descricao} onChange={(e) => setDescricao(e.target.value)}
            placeholder="Forneça mais detalhes..." className="custom-input event-description-input" />
        </div>

        <label htmlFor="event-all-day" style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', cursor: 'pointer', fontWeight: 600, fontSize: '0.92rem' }}>
          <input
            id="event-all-day"
            type="checkbox"
            checked={diaInteiro}
            onChange={e => onToggleAllDay(e.target.checked)}
          />{' '}
          Evento de dia inteiro
        </label>

        <div className="event-form-row">
          <div>
            <span className="modal-label">DATA DE INÍCIO *</span>
            <CustomDatePicker value={data} onChange={setData} placeholder="dd/mm/aaaa" className="custom-input" />
          </div>
          {!diaInteiro && (
            <div>
              <span className="modal-label">HORÁRIO DE INÍCIO *</span>
              <CustomTimePicker value={horario} onChange={setHorario} placeholder="-- : --" className="custom-input" />
            </div>
          )}
        </div>

        <div className="event-form-row">
          <div>
            <span className="modal-label">DATA DE TÉRMINO (OPCIONAL)</span>
            <CustomDatePicker value={dataFim} onChange={setDataFim} placeholder="Mesmo dia ou término" className="custom-input" />
          </div>
          {!diaInteiro && (
            <div>
              <span className="modal-label">HORÁRIO DE TÉRMINO (OPCIONAL)</span>
              <CustomTimePicker value={horarioFim} onChange={setHorarioFim} placeholder="-- : --" className="custom-input" />
            </div>
          )}
        </div>

        <div className="event-form-row">
          <div>
            <span className="modal-label">CAMPUS</span>
            <CustomSelect options={campiOptions} value={campus} onChange={setCampus} placeholder="Selecione..." ariaLabel="Campus" dropUp />
          </div>
          <div>
            <span className="modal-label">ÁREA</span>
            <CustomSelect options={areasOptions} value={area} onChange={setArea} placeholder="Selecione..." ariaLabel="Área" dropUp />
          </div>
        </div>
        <div className="event-form-row">
          <div>
            <label htmlFor="event-location" className="modal-label">LOCAL EXATO</label>
            <input id="event-location" type="text" maxLength={250} value={local} onChange={(e) => setLocal(e.target.value)} placeholder="Ex: Auditório, S9, MOCAP..." className="custom-input" />
          </div>
          <div>
            <span className="modal-label">VISIBILIDADE *</span>
            <CustomSelect
              options={visibilidadeOptions}
              value={visibilidade}
              onChange={setVisibilidade}
              placeholder="Selecione..."
              ariaLabel="Visibilidade"
              allowClear={!eventoEmEdicao}
              disabled={Boolean(eventoEmEdicao)}
              dropUp
            />
          </div>
        </div>
        {visibilidade === 'Sugestão' && <p id="suggestion-help" className="management-muted">Seu evento será analisado por professores e administradores antes da publicação. Você receberá a confirmação e o resultado pelo sino de notificações.</p>}
        <div>
          <label htmlFor="event-url" className="modal-label">LINK EXTERNO</label>
          <input id="event-url" type="url" maxLength={2000} value={linkExterno} onChange={(e) => setLinkExterno(e.target.value)} placeholder="Ex: https://sigaa.unb.br/..." className="custom-input" />
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '1rem' }}>
          <button type="button" disabled={savingEvent} onClick={onClose} style={{ padding: '12px 20px', borderRadius: '16px', background: 'transparent', color: textMuted, border: `1px solid ${borderColor}`, cursor: 'pointer', fontWeight: 600 }}>
            Cancelar
          </button>
          <button type="submit" disabled={savingEvent} style={{ padding: '12px 24px', borderRadius: '16px', background: 'rgba(0, 95, 210, 1)', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: 600, boxShadow: '0 4px 15px rgba(0, 139, 255, 0.3)' }}>
            {resolveEventSubmitLabel(savingEvent, eventoEmEdicao, visibilidade)}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function RemoveEventModal({ eventoParaRemover, removendoEvento, visaoEventos, onCancel, onConfirm }) {
  if (!eventoParaRemover) return null;
  return (
    <Modal
      title={eventoParaRemover.salvoNaAgenda ? 'Remover dos meus eventos' : 'Confirmar exclusão'}
      busy={removendoEvento}
      onClose={() => { if (!removendoEvento) onCancel(); }}
    >
      <p className="dialog-event-title">{eventoParaRemover.titulo}</p>
      <p className="management-muted" style={{ marginBottom: '16px' }}>
        {resolveRemovalMessage(visaoEventos, eventoParaRemover.salvoNaAgenda)}
      </p>
      <footer className="dialog-actions">
        <button
          type="button"
          className="manage-button"
          disabled={removendoEvento}
          onClick={onCancel}
        >
          Cancelar
        </button>
        <button
          type="button"
          className="manage-button primary"
          disabled={removendoEvento}
          onClick={onConfirm}
        >
          {resolveRemovalConfirmLabel(removendoEvento, eventoParaRemover.salvoNaAgenda)}
        </button>
      </footer>
    </Modal>
  );
}

export default function SegundaPagina() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, profile, isProfessor, isAdmin } = useAuth();
  const professorId = isProfessor && !isAdmin ? user?.id : null;
  const [publishedEvents, setPublishedEvents] = useState(null);
  const [publishedEventsRevision, setPublishedEventsRevision] = useState(0);
  const canManagePublic = (event) => isAdmin || Boolean(
    professorId && publishedEvents?.userId === professorId && publishedEvents.ids.has(event.id),
  );

  // --- GERENCIAMENTO DE TEMA PERSISTENTE ---
  const [theme, setTheme] = useState(() => getStoredTheme());

  useEffect(() => {
    setStoredTheme(theme);
  }, [theme]);

  const toggleTheme = () => setTheme(t => t === 'dark' ? 'light' : 'dark');
  const isDark = theme === 'dark';

  // --- ESTADOS DA APLICAÇÃO (COM PERSISTÊNCIA DE FILTROS) ---
  const savedFilters = useMemo(() => getStoredEventFilters(), []);
  const urlAba = searchParams.get('aba');
  const initialVisao = resolveInitialVisao(urlAba, savedFilters.visaoEventos);
  const initialCachedPublic = initialVisao === 'Públicos' ? eventsApi.getCachedPublic() : null;
  const [eventos, setEventos] = useState(() => initialCachedPublic ? initialCachedPublic.map(event => toUiEvent(event)) : []);
  const [carregandoEventos, setCarregandoEventos] = useState(() => !initialCachedPublic);
  const [erroEventos, setErroEventos] = useState('');
  const [reloadRevision, setReloadRevision] = useState(0);

  const [visaoEventos, setVisaoEventos] = useState(initialVisao);
  const [modoVisualizacao, setModoVisualizacao] = useState(savedFilters.modoVisualizacao);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [savingEvent, setSavingEvent] = useState(false);
  const savingEventRef = useRef(false);
  const [suggestionSuccess, setSuggestionSuccess] = useState('');
  const [eventoEmEdicao, setEventoEmEdicao] = useState(null);
  const [eventoParaRemover, setEventoParaRemover] = useState(null);
  const [removendoEvento, setRemovendoEvento] = useState(false);
  const [categoriesList, setCategoriesList] = useState(DEFAULT_CATEGORIES);

  // Estados do Modal
  const [titulo, setTitulo] = useState('');
  const [data, setData] = useState('');
  const [dataFim, setDataFim] = useState('');
  const [horario, setHorario] = useState('');
  const [horarioFim, setHorarioFim] = useState('');
  const [diaInteiro, setDiaInteiro] = useState(false);
  const [campus, setCampus] = useState('');
  const [local, setLocal] = useState('');
  const [area, setArea] = useState('');
  const [descricao, setDescricao] = useState('');
  const [visibilidade, setVisibilidade] = useState('');
  const [linkExterno, setLinkExterno] = useState('');

  // Estados dos Filtros
  const [searchQuery, setSearchQuery] = useState(savedFilters.searchQuery);
  const [filtroArea, setFiltroArea] = useState(savedFilters.filtroArea);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [mobileExportTarget, setMobileExportTarget] = useState(null);
  const [filtroCampus, setFiltroCampus] = useState(savedFilters.filtroCampus);
  const [filtroTurno, setFiltroTurno] = useState(savedFilters.filtroTurno);
  const [filtroDataInicio, setFiltroDataInicio] = useState(savedFilters.filtroDataInicio);
  const [filtroDataFim, setFiltroDataFim] = useState(savedFilters.filtroDataFim);

  useEffect(() => {
    setStoredEventFilters({
      visaoEventos,
      modoVisualizacao,
      searchQuery,
      filtroArea,
      filtroCampus,
      filtroTurno,
      filtroDataInicio,
      filtroDataFim,
    });
  }, [visaoEventos, modoVisualizacao, searchQuery, filtroArea, filtroCampus, filtroTurno, filtroDataInicio, filtroDataFim]);

  useEffect(() => {
    let active = true;
    eventsApi.listCategories()
      .then(items => {
        if (!active || !Array.isArray(items) || !items.length) return;
        const names = items.map(c => c.name).filter(Boolean);
        if (names.length) setCategoriesList(names);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  // --- DADOS BASE PARA OS DROPDOWNS ---
  const areasOptions = useMemo(
    () => categoriesList.map(a => ({ label: a, value: a })),
    [categoriesList],
  );
  const campiOptions = UNB_CAMPUSES;
  const editingPublic = Boolean(
    eventoEmEdicao?.visibilidade === 'Público' && !eventoEmEdicao.criadoPorMim,
  );
  const visibilidadeOptions = buildVisibilityOptions({
    eventoEmEdicao, editingPublic, isProfessor, isAdmin, profile,
  });

  useEffect(() => {
    if (!professorId || visaoEventos !== 'Públicos') {
      setPublishedEvents(null);
      return undefined;
    }
    setPublishedEvents(current => current?.userId === professorId ? { ...current, failed: false } : null);
    let active = true;
    eventsApi.listOwnPublishedIds()
      .then((ids) => {
        if (active) setPublishedEvents(current => ({
          userId: professorId,
          ids: new Set([...ids, ...(current?.userId === professorId ? current.ids : [])]),
          failed: false,
        }));
      })
      .catch(() => {
        if (active) setPublishedEvents(current => ({
          userId: professorId,
          ids: current?.userId === professorId ? current.ids : new Set(),
          failed: true,
        }));
      });
    return () => { active = false; };
  }, [professorId, visaoEventos, publishedEventsRevision]);

  const myEventsUserId = visaoEventos === 'MEUS' ? user?.id : null;
  useEffect(() => {
    let active = true;
    const loadPersonalEvents = async () => {
      if (!user) {
        setEventos([]);
        setCarregandoEventos(false);
        setErroEventos('Entre na sua conta para acessar seus eventos e compromissos.');
        return;
      }
      setCarregandoEventos(true);
      try {
        const mapped = await fetchMyEventsList();
        if (active) setEventos(mapped);
      } catch (error) {
        if (active) setErroEventos(error.message || 'Não foi possível carregar os eventos.');
      } finally {
        if (active) setCarregandoEventos(false);
      }
    };
    const loadPublicEvents = async () => {
      const cached = eventsApi.getCachedPublic();
      setEventos(cached ? cached.map(event => toUiEvent(event)) : []);
      setCarregandoEventos(!cached);
      try {
        const result = await eventsApi.listPublic();
        if (active) setEventos(result.map(event => toUiEvent(event)));
      } catch (error) {
        if (active && !cached) setErroEventos(error.message || 'Não foi possível carregar os eventos.');
      } finally {
        if (active) setCarregandoEventos(false);
      }
    };
    const loadEvents = async () => {
      setErroEventos('');
      if (visaoEventos === 'MEUS') await loadPersonalEvents();
      else await loadPublicEvents();
    };
    void loadEvents();
    return () => { active = false; };
  }, [visaoEventos, myEventsUserId, reloadRevision]);

  // --- HANDLERS ---
  const resetModal = () => {
    setTitulo('');
    setData('');
    setDataFim('');
    setHorario('');
    setHorarioFim('');
    setDiaInteiro(false);
    setCampus('');
    setLocal('');
    setArea('');
    setDescricao('');
    setVisibilidade('');
    setLinkExterno('');
    setEventoEmEdicao(null);
    setErroEventos('');
  };

  const applySavedEventToState = (mappedEvent, isPersonalResult) => {
    if (!isPersonalResult && visaoEventos !== 'Públicos') {
      setVisaoEventos('Públicos');
      setEventos([mappedEvent]);
      return;
    }
    if (isPersonalResult && visaoEventos !== 'MEUS') {
      setVisaoEventos('MEUS');
      setEventos([mappedEvent]);
      return;
    }
    setEventos((current) => {
      if (!eventoEmEdicao) return [mappedEvent, ...current];
      return current.map((event) => (
        event.id === mappedEvent.id && event.visibilidade === mappedEvent.visibilidade
          ? mappedEvent
          : event
      ));
    });
  };

  const persistEventMutation = async (payload) => {
    if (editingPublic) {
      if (!canManagePublic(eventoEmEdicao)) {
        throw new Error('Apenas o autor ou um administrador pode editar este evento.');
      }
      return eventsApi.updatePublic(eventoEmEdicao.id, payload);
    }
    if (eventoEmEdicao) return eventsApi.updatePersonal(eventoEmEdicao.id, payload);
    if (visibilidade !== 'Público') return eventsApi.createPersonal(payload);

    const created = await eventsApi.createPublic(payload);
    if (professorId) {
      setPublishedEvents(current => ({
        userId: professorId,
        ids: new Set([created.id, ...(current?.userId === professorId ? current.ids : [])]),
        failed: current?.userId === professorId && current.failed,
      }));
    }
    return created;
  };

  const handleAdicionarEvento = async (e) => {
    e.preventDefault();
    if (savingEventRef.current) return;
    const validationError = validateEventInput({ titulo, data, dataFim, diaInteiro, horario, visibilidade });
    if (validationError) {
      setErroEventos(validationError);
      return;
    }

    savingEventRef.current = true;
    setSavingEvent(true);
    try {
      setErroEventos('');
      const payload = toApiEvent({
        titulo, data, dataFim, horario, horarioFim, diaInteiro, campus, local, area, descricao, linkExterno,
      });
      if (visibilidade === 'Sugestão' && !eventoEmEdicao) {
        await eventsApi.suggest(payload);
        window.dispatchEvent(new Event('suggestion-submitted'));
        setSuggestionSuccess('Sugestão enviada! Acompanhe a análise pelo sino de notificações.');
        resetModal();
        setIsModalOpen(false);
        return;
      }
      const savedEvent = await persistEventMutation(payload);
      let isPersonalResult = visibilidade !== 'Público';
      if (editingPublic) isPersonalResult = false;
      else if (eventoEmEdicao) isPersonalResult = true;
      applySavedEventToState(toUiEvent(savedEvent, isPersonalResult), isPersonalResult);
      resetModal();
      setIsModalOpen(false);
      setSuggestionSuccess(resolveSavedEventMessage({ editingPublic, eventoEmEdicao, visibilidade }));
    } catch (error) {
      setErroEventos(error.message || 'Não foi possível salvar o evento.');
    } finally {
      savingEventRef.current = false;
      setSavingEvent(false);
    }
  };

  const handleEditarEvento = (evento) => {
    const isPublicEdit = evento.visibilidade === 'Público' && !evento.criadoPorMim;
    if (isPublicEdit && !canManagePublic(evento)) return;
    setErroEventos('');
    setEventoEmEdicao(evento);
    setTitulo(evento.titulo);
    setData(evento.data);
    setDiaInteiro(Boolean(evento.diaInteiro));
    setDataFim(evento.dataFim && evento.dataFim !== evento.data ? evento.dataFim : '');
    setHorario(evento.diaInteiro ? '' : (evento.horario || ''));
    setHorarioFim(evento.diaInteiro ? '' : (evento.horarioFim || ''));
    setCampus(evento.campus);
    setLocal(evento.local);
    setArea(evento.area);
    setDescricao(evento.descricao);
    setVisibilidade(isPublicEdit ? 'Público' : 'Privado');
    setLinkExterno(isPublicEdit ? (evento.linkExterno || '') : '');
    setIsModalOpen(true);
  };

  const handleSolicitarRemocao = (evento) => {
    setErroEventos('');
    setEventoParaRemover(evento);
  };

  const handleConfirmarRemocao = async () => {
    if (!eventoParaRemover || removendoEvento) return;
    const evento = eventoParaRemover;
    const idParaRemover = evento.id;
    setRemovendoEvento(true);
    try {
      setErroEventos('');
      if (visaoEventos === 'MEUS' && evento.salvoNaAgenda) {
        await eventsApi.removeSaved(idParaRemover);
        setSuggestionSuccess(`"${evento.titulo}" foi removido dos seus eventos salvos.`);
      } else if (visaoEventos === 'MEUS') {
        await eventsApi.deletePersonal(idParaRemover);
        setSuggestionSuccess(`Compromisso "${evento.titulo}" excluído da sua agenda.`);
      } else {
        await eventsApi.deletePublic(idParaRemover);
        setSuggestionSuccess(`Evento público "${evento.titulo}" excluído do catálogo.`);
      }
      setEventos((current) => current.filter((event) => !(event.id === idParaRemover && event.visibilidade === evento.visibilidade)));
      setEventoParaRemover(null);
    } catch (error) {
      setErroEventos(error.message || 'Não foi possível excluir o evento.');
      setEventoParaRemover(null);
    } finally {
      setRemovendoEvento(false);
    }
  };

  const clearAllFilters = () => {
    setSearchQuery('');
    setFiltroArea([]);
    setFiltroCampus([]);
    setFiltroTurno([]);
    setFiltroDataInicio('');
    setFiltroDataFim('');
    clearStoredEventFilters();
  };

  const filterCount = [filtroArea.length, filtroCampus.length, filtroTurno.length, filtroDataInicio, filtroDataFim].filter(Boolean).length;
  const normalizedQuery = normalizeEventSearch(searchQuery);
  const hasActiveFilters = Boolean(normalizedQuery || filterCount);

  // --- LÓGICA DE FILTRAGEM ---
  const eventosElegiveis = useMemo(
    () => eventos.filter(evento => matchesEventFilters(evento, {
      visaoEventos, filtroArea, filtroCampus, filtroTurno, filtroDataInicio, filtroDataFim,
    })),
    [eventos, visaoEventos, filtroArea, filtroCampus, filtroTurno, filtroDataInicio, filtroDataFim],
  );
  const eventSearchIndex = useMemo(() => buildEventSearchIndex(eventosElegiveis), [eventosElegiveis]);
  const eventosFiltrados = useMemo(
    () => normalizedQuery ? searchIndexedEvents(eventSearchIndex, normalizedQuery) : eventosElegiveis,
    [eventSearchIndex, eventosElegiveis, normalizedQuery],
  );

  // --- ESTILIZAÇÃO DINÂMICA ---
  const bgColor = isDark ? '#080c16' : '#f0f4f8';
  const textColor = isDark ? '#ffffff' : '#1a1a2e';
  const textMuted = isDark ? '#94a3b8' : '#526278';
  const accentColor = '#008bff';
  const borderColor = isDark ? 'rgba(255, 255, 255, 0.15)' : 'rgba(0, 0, 0, 0.15)';

  return (
    <div style={{ minHeight: '100vh', backgroundColor: bgColor, color: textColor, paddingBottom: '4rem', transition: 'background-color 0.3s' }}>

      <NavBar pageType="second" isDark={isDark} toggleTheme={toggleTheme} />

      <main className="events-page">

        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '2.5rem' }}>
          <div className="btn-toggle-group">
            <button
              type="button"
              onClick={() => setVisaoEventos('Públicos')}
              className={`btn-toggle-item ${visaoEventos === 'Públicos' ? 'active' : ''}`}
              aria-pressed={visaoEventos === 'Públicos'}
            >
              Eventos Públicos
            </button>
            <button
              type="button"
              onClick={() => setVisaoEventos('MEUS')}
              className={`btn-toggle-item ${visaoEventos === 'MEUS' ? 'active' : ''}`}
              aria-pressed={visaoEventos === 'MEUS'}
            >
              Meus Eventos
            </button>
          </div>
        </div>

        <EventsFiltersBar
          filtersOpen={filtersOpen}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          normalizedQuery={normalizedQuery}
          filterCount={filterCount}
          onToggleFilters={() => setFiltersOpen(open => !open)}
          user={user}
          visaoEventos={visaoEventos}
          onMobileExportTarget={setMobileExportTarget}
          onOpenCreate={() => {
            resetModal();
            setVisibilidade(visaoEventos === 'Públicos' && (isProfessor || isAdmin) ? 'Público' : 'Privado');
            setIsModalOpen(true);
          }}
          areasOptions={areasOptions}
          filtroArea={filtroArea}
          onFiltroArea={setFiltroArea}
          campiOptions={campiOptions}
          filtroCampus={filtroCampus}
          onFiltroCampus={setFiltroCampus}
          filtroTurno={filtroTurno}
          onFiltroTurno={setFiltroTurno}
          filtroDataInicio={filtroDataInicio}
          onFiltroDataInicio={setFiltroDataInicio}
          filtroDataFim={filtroDataFim}
          onFiltroDataFim={setFiltroDataFim}
          hasActiveFilters={hasActiveFilters}
          onClearFilters={clearAllFilters}
        />

        <Feedback success={suggestionSuccess} />
        <div className="events-section-header">
          <h2 className="events-section-title">
            {visaoEventos === 'MEUS' ? 'MEUS EVENTOS' : 'EVENTOS PÚBLICOS'}
            <span className="material-symbols-outlined" aria-hidden="true" style={{ color: accentColor, fontSize: '1.4rem' }}>event</span>
          </h2>
          <div className="events-section-actions">
            {user && visaoEventos === 'MEUS' && (
              <GoogleCalendarConnection key={user.id} callbackResult={searchParams.get('google_calendar')}
                events={carregandoEventos || erroEventos ? [] : eventosFiltrados}
                mobileTriggerTarget={mobileExportTarget}
                onCloseCallback={() => setSearchParams(current => {
                  const next = new URLSearchParams(current);
                  next.delete('google_calendar');
                  return next;
                }, { replace: true })} />
            )}
            <fieldset className="btn-toggle-group events-view-toggle" aria-label="Visualização dos eventos">
              <button
                type="button"
                className={`btn-toggle-item ${modoVisualizacao === 'lista' ? 'active' : ''}`}
                aria-pressed={modoVisualizacao === 'lista'}
                onClick={() => setModoVisualizacao('lista')}
              >
                Lista
              </button>
              <button
                type="button"
                className={`btn-toggle-item ${modoVisualizacao === 'calendario' ? 'active' : ''}`}
                aria-pressed={modoVisualizacao === 'calendario'}
                onClick={() => setModoVisualizacao('calendario')}
              >
                Calendário
              </button>
            </fieldset>
          </div>
        </div>

        {erroEventos && (
          <EventError message={erroEventos} onRetry={() => setReloadRevision(v => v + 1)} />
        )}
        {visaoEventos === 'Públicos' && professorId && publishedEvents?.userId === professorId && publishedEvents.failed && (
          <EventError
            message="Não foi possível consultar quais eventos públicos você pode gerenciar."
            onRetry={() => setPublishedEventsRevision(value => value + 1)}
          />
        )}

        <EventsContentView
          modoVisualizacao={modoVisualizacao}
          eventosFiltrados={eventosFiltrados}
          carregandoEventos={carregandoEventos}
          erroEventos={erroEventos}
          hasActiveFilters={hasActiveFilters}
          onClearFilters={clearAllFilters}
          visaoEventos={visaoEventos}
          canManagePublic={canManagePublic}
          textColor={textColor}
          onOpen={ev => navigate(`/evento/${ev.id}`, { state: { evento: ev } })}
          onEdit={handleEditarEvento}
          onRemove={handleSolicitarRemocao}
        />
      </main>

      <EventFormModal
        isOpen={isModalOpen}
        eventoEmEdicao={eventoEmEdicao}
        editingPublic={editingPublic}
        savingEvent={savingEvent}
        erroEventos={erroEventos}
        titulo={titulo}
        setTitulo={setTitulo}
        descricao={descricao}
        setDescricao={setDescricao}
        diaInteiro={diaInteiro}
        onToggleAllDay={(checked) => {
          setDiaInteiro(checked);
          if (checked) {
            setHorario('');
            setHorarioFim('');
          }
        }}
        data={data}
        setData={setData}
        horario={horario}
        setHorario={setHorario}
        dataFim={dataFim}
        setDataFim={setDataFim}
        horarioFim={horarioFim}
        setHorarioFim={setHorarioFim}
        campiOptions={campiOptions}
        campus={campus}
        setCampus={setCampus}
        areasOptions={areasOptions}
        area={area}
        setArea={setArea}
        local={local}
        setLocal={setLocal}
        visibilidadeOptions={visibilidadeOptions}
        visibilidade={visibilidade}
        setVisibilidade={setVisibilidade}
        linkExterno={linkExterno}
        setLinkExterno={setLinkExterno}
        textMuted={textMuted}
        borderColor={borderColor}
        onClose={() => { setIsModalOpen(false); resetModal(); }}
        onSubmit={handleAdicionarEvento}
      />
      <RemoveEventModal
        eventoParaRemover={eventoParaRemover}
        removendoEvento={removendoEvento}
        visaoEventos={visaoEventos}
        onCancel={() => setEventoParaRemover(null)}
        onConfirm={handleConfirmarRemocao}
      />
    </div>
  );
}
