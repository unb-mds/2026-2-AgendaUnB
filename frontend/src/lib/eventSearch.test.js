import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEventSearchIndex,
  normalizeEventSearch,
  searchIndexedEvents,
} from './eventSearch.js';

test('normalizeEventSearch remove acentos, pontuação e valores nulos com segurança', () => {
  assert.equal(normalizeEventSearch('Semana Universitária — UnB (2026)!'), 'semana universitaria unb 2026');
  assert.equal(normalizeEventSearch(null), '');
  assert.equal(normalizeEventSearch(undefined), '');
});

test('searchIndexedEvents ordena por relevância entre título exato, substring, detalhes e prefixo', () => {
  const exactTitle = { id: '1', titulo: 'Robótica', local: 'Auditório', campus: 'Darcy', area: 'Tecnologia', descricao: '' };
  const phraseTitle = { id: '2', titulo: 'Oficina de Robótica Avançada', local: 'Lab', campus: 'FCTE', area: 'Extensão', descricao: '' };
  const prefixTitle = { id: '3', titulo: 'Robóticos no Campus', local: 'PAT', campus: 'Darcy', area: 'Extensão', descricao: '' };
  const detailMatch = { id: '4', titulo: 'Encontro Anual', local: 'Galpão de Robótica', campus: 'Darcy', area: 'Pesquisa', descricao: '' };
  const descMatch = { id: '5', titulo: 'Seminário Geral', local: 'ICC', campus: 'Darcy', area: 'Acadêmico', descricao: 'Conversas sobre robótica livre' };

  const index = buildEventSearchIndex([descMatch, detailMatch, prefixTitle, phraseTitle, exactTitle]);

  assert.deepEqual(
    searchIndexedEvents(index, 'robotica').map(e => e.id),
    ['1', '2', '4', '5'],
  );
  assert.deepEqual(
    searchIndexedEvents(index, 'robotic').map(e => e.id),
    ['3', '2', '1', '4', '5'],
  );
  // Conectores são ignorados quando há palavras-chave; quando vêm sozinhos viram critério de busca.
  assert.deepEqual(
    searchIndexedEvents(index, 'oficina de robotica').map(e => e.id),
    ['2'],
  );
  assert.deepEqual(
    searchIndexedEvents(index, 'de').map(e => e.id),
    ['2', '4'],
  );
  // Termo de 1 caractere não dispara busca por prefixo parcial.
  assert.deepEqual(searchIndexedEvents(index, 'r'), []);
  assert.deepEqual(searchIndexedEvents(index, 'inexistente'), []);
});
