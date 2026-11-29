export const siteUrl = 'https://agendaunb.com.br';

export const searchPages = {
  '/': {
    title: 'Agenda UnB | Eventos e organização acadêmica da UnB',
    description: 'Encontre eventos nos campi da Universidade de Brasília e organize datas de provas, trabalhos e outros compromissos da sua rotina acadêmica.',
  },
  '/eventos': {
    title: 'Eventos da UnB por campus | Agenda UnB',
    description: 'Consulte a agenda pública de eventos da UnB e filtre por campus, área ou turno. Confira datas, locais e links para as atividades publicadas.',
  },
};

export function eventTitle(title) {
  return `${title} | Eventos da UnB`;
}

export function eventDescription({ description, title, location, campus }) {
  const text = description?.replace(/\*+/g, '').replace(/\s+/g, ' ').trim();
  if (text) {
    if (text.length <= 157) return text;
    const head = text.slice(0, 157);
    const lastSpace = head.lastIndexOf(' ');
    const truncated = lastSpace > 0 ? head.slice(0, lastSpace) : head;
    return `${truncated}…`;
  }
  const place = location || campus;
  const suffix = place ? ` em ${place}` : '';
  return `Confira a data e os detalhes de ${title}${suffix} na agenda da UnB.`;
}
