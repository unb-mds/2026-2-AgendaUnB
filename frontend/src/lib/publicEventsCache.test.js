import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addCivilDays,
  clearPublicCache,
  getCachedPublic,
  isCachedPublicFresh,
  PUBLIC_EVENTS_CACHE_KEY,
  PUBLIC_EVENTS_FRESH_TTL_MS,
  PUBLIC_EVENTS_MAX_STALE_TTL_MS,
  setCachedPublic,
  toApiEvent,
  toUiEvent,
} from './publicEventsCache.js';

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: (key) => { store.delete(key); },
  };
}

test('armazena e recupera eventos públicos em cache respeitando TTL fresco e expirado', () => {
  const storage = createMemoryStorage();
  const baseTime = 1_700_000_000_000;
  const sample = [{ id: 'ev-1', title: 'Semana Universitária', starts_at: '2026-11-15T14:00:00Z' }];

  setCachedPublic(sample, baseTime, storage);
  assert.deepEqual(getCachedPublic(baseTime + 1000, storage), sample);
  assert.equal(isCachedPublicFresh(baseTime + PUBLIC_EVENTS_FRESH_TTL_MS, storage), true);
  assert.equal(isCachedPublicFresh(baseTime + PUBLIC_EVENTS_FRESH_TTL_MS + 1, storage), false);

  // Ainda utilizável em modo stale-while-revalidate antes de 24h
  assert.deepEqual(getCachedPublic(baseTime + PUBLIC_EVENTS_MAX_STALE_TTL_MS, storage), sample);

  // Expirado após 24h e removido do storage
  assert.equal(getCachedPublic(baseTime + PUBLIC_EVENTS_MAX_STALE_TTL_MS + 1, storage), null);
  assert.equal(storage.getItem(PUBLIC_EVENTS_CACHE_KEY), null);
});

test('clearPublicCache invalida a leitura em memória e no storage', () => {
  const storage = createMemoryStorage();
  const now = 1_700_000_000_000;
  setCachedPublic([{ id: 'ev-2', title: 'Palestra', starts_at: '2026-11-16T10:00:00Z' }], now, storage);
  assert.ok(getCachedPublic(now, storage));

  clearPublicCache(storage);
  assert.equal(getCachedPublic(now, storage), null);
  assert.equal(isCachedPublicFresh(now, storage), false);
});

test('ignora JSON corrompido ou payload inesperado no storage sem lançar erro', () => {
  const storage = createMemoryStorage();
  storage.setItem(PUBLIC_EVENTS_CACHE_KEY, '{invalido');
  assert.equal(getCachedPublic(Date.now(), storage), null);

  storage.setItem(PUBLIC_EVENTS_CACHE_KEY, JSON.stringify({ events: 'nao-array', timestamp: Date.now() }));
  assert.equal(getCachedPublic(Date.now(), storage), null);
});

test('toUiEvent e toApiEvent convertem eventos públicos e privados mantendo o contrato', () => {
  const ui = toUiEvent({
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Oficina de Robótica',
    description: 'Aberta ao público',
    starts_at: '2026-11-20T17:30:00Z',
    campus: 'Faculdade do Gama (FCTE)',
    category: 'Extensão',
    location: 'MOCAP',
    external_url: 'https://agendaunb.com.br',
    organizer_name: 'Docente UnB',
    organizer_avatar: null,
    source: 'agenda_unb_noticias',
    source_url: 'https://noticias.unb.br/component/agenda/agenda/42',
    all_day: false,
  });

  assert.equal(ui.titulo, 'Oficina de Robótica');
  assert.equal(ui.visibilidade, 'Público');
  assert.equal(ui.criadoPorMim, false);
  assert.equal(ui.campus, 'Faculdade do Gama (FCTE)');
  assert.equal(ui.area, 'Extensão');
  assert.equal(ui.fonte, 'agenda_unb_noticias');
  assert.equal(ui.fonteUrl, 'https://noticias.unb.br/component/agenda/agenda/42');
  assert.equal(ui.diaInteiro, false);

  const allDayUi = toUiEvent({
    id: '22222222-2222-4222-8222-222222222222',
    title: 'Semana Universitária 2026',
    starts_at: '2026-11-18T03:00:00Z',
    start_date: '2026-11-18',
    end_date: '2026-11-21',
    all_day: true,
    source: 'agenda_unb_noticias',
    source_url: 'https://noticias.unb.br/component/agenda/agenda/100',
  });

  assert.equal(allDayUi.diaInteiro, true);
  assert.equal(allDayUi.data, '2026-11-18');
  assert.equal(allDayUi.dataFim, '2026-11-20');
  assert.equal(allDayUi.startDate, '2026-11-18');
  assert.equal(allDayUi.endDate, '2026-11-21');
  assert.equal(allDayUi.horario, 'Dia inteiro');
  assert.equal(allDayUi.fonte, 'agenda_unb_noticias');
  assert.equal(allDayUi.fonteUrl, 'https://noticias.unb.br/component/agenda/agenda/100');

  const multiHourPersonalUi = toUiEvent({
    id: '33333333-3333-4333-8333-333333333333',
    title: 'Prova 2 de Cálculo',
    description: 'Tipo de avaliação: Prova\n\nConteúdo: integrais',
    starts_at: '2026-11-25T17:00:00Z',
    ends_at: '2026-11-25T18:50:00Z',
    all_day: false,
    campus: 'Darcy Ribeiro (Plano Piloto)',
    category: 'Acadêmico',
    location: 'PAT AT-011',
    origin: { syllabusId: 's-1', candidateId: 'c-1', page: 2, excerpt: 'Prova 2: 25/11' },
  }, true);

  assert.equal(multiHourPersonalUi.visibilidade, 'Privado');
  assert.equal(multiHourPersonalUi.criadoPorMim, true);
  assert.equal(multiHourPersonalUi.data, '2026-11-25');
  assert.equal(multiHourPersonalUi.dataFim, '2026-11-25');
  assert.equal(multiHourPersonalUi.horario, '14:00');
  assert.equal(multiHourPersonalUi.horarioFim, '15:50');
  assert.equal(multiHourPersonalUi.local, 'PAT AT-011');
  assert.equal(multiHourPersonalUi.origem.candidateId, 'c-1');

  const apiPayload = toApiEvent({
    titulo: '  Reunião do Centro Acadêmico  ',
    data: '2026-11-21',
    horario: '14:00',
    campus: 'Darcy Ribeiro (Plano Piloto)',
    local: 'ICC Sul',
    area: 'Acadêmico',
    descricao: '  Pauta semestral  ',
    linkExterno: '',
  });

  assert.equal(apiPayload.title, 'Reunião do Centro Acadêmico');
  assert.equal(apiPayload.description, 'Pauta semestral');
  assert.equal(apiPayload.location, 'ICC Sul');
  assert.equal('external_url' in apiPayload, false);
  assert.ok(apiPayload.starts_at.endsWith('Z'));
});

test('toUiEvent usa fuso America/Sao_Paulo e toApiEvent trata dia inteiro e intervalos', () => {
  // 2026-11-19T01:30:00Z corresponde a 18/11 às 22:30 em Brasília (-03:00)
  const lateNightUi = toUiEvent({
    id: '33333333-3333-4333-8333-333333333333',
    title: 'Observação Astronômica',
    starts_at: '2026-11-19T01:30:00Z',
    ends_at: '2026-11-19T02:30:00Z',
    outbound_clicks_count: 7,
  });

  assert.equal(lateNightUi.data, '2026-11-18');
  assert.equal(lateNightUi.horario, '22:30');
  assert.equal(lateNightUi.horarioFim, '23:30');
  assert.equal(lateNightUi.interessadosCount, 7);

  const allDayPayload = toApiEvent({
    titulo: 'Semana Universitária',
    data: '2026-11-18',
    dataFim: '2026-11-20',
    diaInteiro: true,
  });
  assert.equal(allDayPayload.all_day, true);
  assert.equal(allDayPayload.start_date, '2026-11-18');
  assert.equal(allDayPayload.end_date, '2026-11-21');

  const timedRange = toApiEvent({
    titulo: 'Oficina',
    data: '2026-11-20',
    horario: '14:00',
    horarioFim: '16:00',
  });
  assert.equal(timedRange.all_day, false);
  assert.ok(timedRange.ends_at.endsWith('Z'));

  assert.throws(() => toApiEvent({
    titulo: 'Inválido',
    data: '2026-11-20',
    horario: '14:00',
    horarioFim: '13:00',
  }));
});

test('addCivilDays lida com datas inválidas e viradas de mês e ano', () => {
  assert.equal(addCivilDays('', 1), '');
  assert.equal(addCivilDays(null, 1), '');
  assert.equal(addCivilDays('data-invalida', 1), 'data-invalida');
  assert.equal(addCivilDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addCivilDays('2026-03-01', -1), '2026-02-28');
});

test('toUiEvent e toApiEvent tratam limites de datas, contagem de cliques e erros de validação', () => {
  const clampedAllDay = toUiEvent({
    id: 'clamped-1',
    title: 'Evento de um dia',
    starts_at: '2026-11-20T03:00:00Z',
    start_date: '2026-11-20',
    end_date: '2026-11-20',
    all_day: true,
    interessados_count: 4,
  });
  assert.equal(clampedAllDay.dataFim, '2026-11-20');
  assert.equal(clampedAllDay.interessadosCount, 4);

  const clampedTimed = toUiEvent({
    id: 'clamped-2',
    title: 'Evento com fim anterior ao início',
    starts_at: '2026-11-20T15:00:00Z',
    ends_at: '2026-11-19T15:00:00Z',
    all_day: false,
  });
  assert.equal(clampedTimed.dataFim, '2026-11-20');
  assert.equal(clampedTimed.interessadosCount, 0);

  assert.throws(() => toApiEvent({ titulo: 'Sem data', data: '' }), Error);
  assert.throws(() => toApiEvent({
    titulo: 'Fim antes do início',
    data: '2026-11-20',
    dataFim: '2026-11-19',
    diaInteiro: true,
  }), Error);
  assert.throws(() => toApiEvent({ titulo: 'Sem hora', data: '2026-11-20', horario: '' }), Error);
  assert.throws(() => toApiEvent({ titulo: 'Hora dia inteiro', data: '2026-11-20', horario: 'Dia inteiro' }), Error);
  assert.throws(() => toApiEvent({ titulo: 'Início inválido', data: '2026-99-99', horario: '14:00' }), TypeError);
  assert.throws(() => toApiEvent({
    titulo: 'Término inválido',
    data: '2026-11-20',
    horario: '14:00',
    horarioFim: '99:99',
  }), TypeError);

  const multiDayTimed = toApiEvent({
    titulo: 'Congresso',
    data: '2026-11-20',
    dataFim: '2026-11-21',
    horario: '14:00',
    linkExterno: ' https://unb.br ',
  });
  assert.equal(multiDayTimed.external_url, 'https://unb.br');
  assert.equal(multiDayTimed.ends_at, '2026-11-21T17:00:00.000Z');
});

test('cache público ignora falhas de storage e lida com armazenamento ausente ou valores inválidos', () => {
  const brokenStorage = {
    getItem: () => { throw new Error('denied'); },
    setItem: () => { throw new Error('quota'); },
    removeItem: () => { throw new Error('denied'); },
  };
  const payload = [{ id: 'ev-3', title: 'Teste', starts_at: '2026-11-20T12:00:00Z' }];
  assert.equal(setCachedPublic('nao-array', Date.now(), brokenStorage), 'nao-array');
  assert.deepEqual(setCachedPublic(payload, Date.now(), brokenStorage), payload);
  assert.equal(getCachedPublic(Date.now(), brokenStorage), null);
  assert.equal(isCachedPublicFresh(Date.now(), brokenStorage), false);
  clearPublicCache(brokenStorage);

  setCachedPublic(payload, 1_700_000_000_000, null);
  assert.deepEqual(getCachedPublic(1_700_000_000_000, null), payload);
  clearPublicCache(null);
  assert.equal(getCachedPublic(1_700_000_000_000, null), null);
});
