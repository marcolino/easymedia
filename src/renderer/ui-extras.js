function clockTime(value) {
  const date = new Date(value);
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function updateClocks() {
  const now = new Date();
  const value = clockTime(now).padStart(5, '0');
  const locale = document.documentElement.lang || undefined;
  const dateLabel = now.toLocaleDateString(locale === 'en' ? 'en-GB' : locale, { day: 'numeric', month: 'short' });
  const shortDate = dateLabel.replace(/\p{L}/u, letter => letter.toLocaleUpperCase(locale));
  for (const clock of document.querySelectorAll('.current-clock')) {
    clock.removeAttribute("title");
    if (clock.dataset.time === value && clock.dataset.date === shortDate) continue;
    clock.dataset.date = shortDate;
    clock.dataset.time = value;
    clock.setAttribute('aria-label', `${shortDate} ${value}`);
    const part = text => {
      const span = document.createElement('span');
      span.className = 'clock-part';
      span.textContent = text;
      span.setAttribute('aria-hidden', 'true');
      return span;
    };
    const date = document.createElement('span');
    date.className = 'clock-part clock-date';
    date.textContent = shortDate;
    clock.replaceChildren(date, part(value));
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
    'Play recording': '▶', 'Watch now': '▶', 'Watch': '▶', 'Preview': '▶',
    'Recordings': '●', 'Go to recordings': '●', 'Record now': '●', 'Schedule recording': '▦',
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
  if (match === 'Schedule recording') icon.classList.add('schedule-record-icon');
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

function renderViewNavigation(nav, current) {
  nav.replaceChildren();
  for (const [view, key, symbol] of [['home', 'Home', '⌂'], ['guide', 'TV Guide', '▤'], ['recordings', 'Recordings', 'video'], ['settings', 'Settings', '⚙']]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'view-nav-button';
    button.disabled = view === current;
    if (button.disabled) button.setAttribute('aria-current', 'page');
    const icon = document.createElement('span');
    icon.className = 'view-nav-icon';
    if (symbol === 'video') {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.8');
      svg.setAttribute('stroke-linejoin', 'round');
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', 'M3 5h12v14H3z M15 10l6-4v12l-6-4z');
      svg.append(path);
      icon.append(svg);
    } else {
      icon.textContent = symbol;
    }
    icon.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.className = 'view-nav-label';
    label.textContent = t(key);
    button.title = t(key);
    button.setAttribute('aria-label', t(key));
    const abbreviations = {
      it: ['Home', 'Guida TV', 'Regist.', 'Impost.'],
      en: ['Home', 'Guide', 'Rec.', 'Settings'],
      fr: ['Accueil', 'Guide TV', 'Enreg.', 'Param.'],
      de: ['Start', 'TV-Guide', 'Aufn.', 'Einst.']
    };
    const short = document.createElement('span');
    short.className = 'view-nav-short';
    short.textContent = (abbreviations[document.documentElement.lang.split('-')[0]] || abbreviations.en)[['home', 'guide', 'recordings', 'settings'].indexOf(view)];
    short.setAttribute('aria-hidden', 'true');
    button.append(icon, label, short);
    const binding = activeRemoteProfile(saved?.remote).bindings.find(b => b.action === view);
    if (binding) {
      const hint = document.createElement('span');
      hint.className = 'remote-nav-hint';
      const colors = { RED: '#d74646', GREEN: '#42a65e', YELLOW: '#e0b82c', BLUE: '#4389e7' };
      const buttonName = binding.button.trim().toUpperCase();
      const keyColors = { F1: colors.RED, F2: colors.GREEN, F3: colors.YELLOW, F4: colors.BLUE };
      const color = colors[buttonName] || (buttonName === binding.key.toUpperCase() ? keyColors[buttonName] : undefined);
      if (color) { hint.style.backgroundColor = color; hint.classList.add('remote-nav-dot'); }
      else hint.textContent = binding.button;
      button.title += ` (${binding.button})`;
      button.append(hint);
    }
    button.onclick = () => window.navigateMediaView(view);
    nav.append(button);
  }
}

// Guide and recordings share the main network state and manual check action.
function syncNetworkButton(button) {
  const source = document.getElementById('network-status');
  button.innerHTML = source.innerHTML;
  button.dataset.state = source.dataset.state || 'online';
  button.title = source.title;
  for (const name of ['aria-label', 'aria-busy']) {
    if (source.hasAttribute(name)) button.setAttribute(name, source.getAttribute(name));
  }
}

function makeNetworkButton() {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'header-button network-status network-status-mirror';
  syncNetworkButton(button);
  button.onclick = () => document.getElementById('network-status').click();
  return button;
}

function makeCloseViewButton() {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'header-button power-button view-close-button';
  button.textContent = '×';
  button.title = `${t('Close')} (F12 / Esc)`;
  button.setAttribute('aria-label', button.title);
  button.onclick = () => window.navigateMediaView('home');
  return button;
}
