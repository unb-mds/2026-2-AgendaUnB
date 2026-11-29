import test from 'node:test';
import assert from 'node:assert/strict';
import { eventDescription, eventTitle, searchPages, siteUrl } from './searchPages.js';

test('searchPages define metadados públicos e títulos de evento consistentes', () => {
  assert.equal(siteUrl, 'https://agendaunb.com.br');
  assert.match(searchPages['/'].title, /Agenda UnB/);
  assert.match(searchPages['/'].description, /Universidade de Brasília/);
  assert.match(searchPages['/eventos'].title, /Eventos da UnB/);
  assert.match(searchPages['/eventos'].description, /agenda pública/);
  assert.equal(eventTitle('Semana Universitária'), 'Semana Universitária | Eventos da UnB');
});

test('eventDescription normaliza markdown, trunca textos longos e aplica fallback por local/campus', () => {
  assert.equal(
    eventDescription({ description: '  **Encontro**   aberto   no auditório  ', title: 'X' }),
    'Encontro aberto no auditório',
  );

  const spaced = Array.from({ length: 40 }, () => 'agenda').join(' ');
  const truncatedSpaced = eventDescription({ description: spaced, title: 'Semana' });
  assert.ok(truncatedSpaced.endsWith('…'));
  assert.ok(truncatedSpaced.length <= 158);
  assert.ok(!truncatedSpaced.slice(0, -1).endsWith(' '));

  const continuous = 'x'.repeat(180);
  const truncatedContinuous = eventDescription({ description: continuous, title: 'Contínuo' });
  assert.equal(truncatedContinuous, `${'x'.repeat(157)}…`);

  assert.equal(
    eventDescription({ description: '   ', title: 'Mostra UnB', location: 'ICC Sul', campus: 'Darcy' }),
    'Confira a data e os detalhes de Mostra UnB em ICC Sul na agenda da UnB.',
  );
  assert.equal(
    eventDescription({ title: 'Mostra UnB', campus: 'Faculdade do Gama (FCTE)' }),
    'Confira a data e os detalhes de Mostra UnB em Faculdade do Gama (FCTE) na agenda da UnB.',
  );
  assert.equal(
    eventDescription({ title: 'Mostra UnB' }),
    'Confira a data e os detalhes de Mostra UnB na agenda da UnB.',
  );
});
