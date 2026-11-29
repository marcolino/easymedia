function clockTime(value) {
  const date = new Date(value);
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function updateClocks() {
  for (const clock of document.querySelectorAll('.current-clock')) {
    const value = clockTime(Date.now()).padStart(5, '0');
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
  const a = new Date(start);
  const b = new Date(stop);
  const day = d => d.getDate();
  const month = d => d.getMonth() + 1;
  const year = d => d.getFullYear();
  const full = d => `${day(d)}/${month(d)}/${year(d)}`;
  let dates = full(a);
  if (full(a) !== full(b)) {
    if (year(a) !== year(b)) dates = `${full(a)}–${full(b)}`;
    else if (month(a) !== month(b)) dates = `${day(a)}/${month(a)}–${full(b)}`;
    else dates = `${day(a)}-${full(b)}`;
  }
  const words = { it: ['dalle', 'alle'], en: ['from', 'to'], fr: ['de', 'à'], de: ['von', 'bis'] };
  const [from, to] = words[language] || words.en;
  return `${dates}, ${from} ${clockTime(start)} ${to} ${clockTime(stop)}`;
}

function decorateButton(button, label, key) {
  const symbols = {
    'Play recording': '▶', 'Watch': '▶', 'Preview': '▶',
    'Recordings': '●', 'Record now': '●', 'Schedule recording': '●',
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
