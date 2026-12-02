function clockTime(value) {
  const date = new Date(value);
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function updateClocks() {
  const now = new Date();
  const value = clockTime(now).padStart(5, '0');
  const locale = document.documentElement.lang || undefined;
  const dateLabel = now.toLocaleDateString(locale, {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });
  for (const clock of document.querySelectorAll('.current-clock')) {
    if (clock.title !== dateLabel) clock.title = dateLabel;
    if (clock.dataset.time === value) continue;
    clock.dataset.time = value;
    clock.setAttribute('aria-label', value);
    const [hours, minutes] = value.split(':');
    const part = text => {
      const span = document.createElement('span');
      span.className = 'clock-part';
      span.textContent = text;
      span.setAttribute('aria-hidden', 'true');
      return span;
    };
    clock.replaceChildren(part(hours), document.createTextNode(':'), part(minutes));
  }
}

function recordingRange(start, stop, language) {
  const locale = { it: 'it-IT', en: 'en-GB', fr: 'fr-FR', de: 'de-DE' }[language] || 'en-GB';
  const date = new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const a = date.format(start);
  const b = date.format(stop);
  return `${a} ${time.format(start)} – ${a === b ? '' : b + ' '}${time.format(stop)}`;
}

function decorateButton(button, label, key) {
  if (button.classList.contains('accordion-toggle') || button.classList.contains('group-accordion-toggle')) {
    button.classList.remove('with-prefix');
    button.textContent = label;
    return;
  }
  const symbols = {
    'Play recording': '▶', 'Watch': '▶', 'Preview': '▶',
    'Recordings': '●', 'Go to recordings': '●', 'Record now': '●', 'Schedule recording': '●',
    'Open recording folder': '▱', 'Recording folder': '▱',
    'Stop recording': '■', 'Delete': '×', 'Delete recurring rule': '×', 'Cancel recording': '×', 'Cancel': '×', 'Save': '✓',
    'Save channel': '✓', 'Save station': '✓', 'Search': '⌕',
    'Search TV channels': '⌕', 'Search radio stations': '⌕',
    'Find logo': '⌕', 'Next page': '→', 'Add TV group': '+',
    'Add radio group': '+', 'Refresh programme guide': '↻',
    'Export configuration': '↓', 'Import configuration': '↑',
    'Restore default settings': '↻', 'Current time': '◷',
    'All TV channels': '▤', 'Favorites only': '★'
  };
  const match = key || Object.keys(symbols).find(k => t(k) === label);
  if (!symbols[match]) return;
  const icon = document.createElement('span');
  icon.className = 'button-prefix';
  if (symbols[match] === '●') icon.classList.add('record-dot');
  icon.setAttribute('aria-hidden', 'true');
  if (match === 'Open recording folder' || match === 'Recording folder' || match === 'Delete' || match === 'Delete recurring rule') {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('stroke-linecap', 'round');
    const shape = document.createElementNS(ns, 'path');
    shape.setAttribute('d', ['Delete', 'Delete recurring rule'].includes(match)
      ? 'M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7'
      : match === 'Open recording folder'
      ? 'M3 19V5h7l2 3h9v3 M3 19l4-8h15l-4 8Z'
      : 'M3 19V5h7l2 3h9v11H3 M9 13h7 M13 10l3 3-3 3');
    svg.append(shape);
    icon.append(svg);
  } else {
    icon.textContent = symbols[match];
  }
  button.replaceChildren(icon, document.createTextNode(label));
  button.classList.add('with-prefix');
}

updateClocks();
setInterval(updateClocks, 1000);
