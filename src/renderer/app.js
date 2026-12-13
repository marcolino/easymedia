const developerDiagnostics = new URLSearchParams(location.search).get('diagnostics') === '1';
const shell = document.getElementById('app-shell');
const home = document.getElementById('channels');
const page = document.getElementById('settings-page');
const gear = document.getElementById('settings-button');
const power = document.getElementById('power-button');
const back = document.getElementById('back-button');
const save = document.getElementById('save-settings');
const toast = document.getElementById('settings-message');
const toastText = document.getElementById('toast-text');
let toastTimer;

function notify(text, type = 'success') {
  clearTimeout(toastTimer);
  toast.hidden = !text;
  toastText.textContent = text;
  toast.dataset.type = type;
  toast.querySelector('.toast-countdown')?.remove();
  if (text) {
    const duration = { success: 2500, info: 3000, warning: 4000, error: 6000 }[type] || 3000;
    toast.insertBefore(createToastCountdown(duration), document.getElementById('toast-close'));
    toastTimer = setTimeout(() => {
      toast.hidden = true;
      toast.querySelector('.toast-countdown')?.remove();
    }, duration);
  }
}

function undoToast(text, action, undoLabel = t('Undo deletion')) {
  const stack = document.getElementById('undo-stack');
  const card = element('div', 'undo-toast');
  const label = element('span', '', text);
  label.setAttribute('role', 'status');
  const undo = button(undoLabel, async () => {
    undo.disabled = true;
    try {
      await action();
      card.remove();
    }
    catch (e) {
      notify(t('Error: {message}', { message: e.message }), 'error');
      undo.disabled = false;
    }
  });
  const close = button('×', () => card.remove());
  tooltip(close, t('Close notification'));
  card.append(label, undo, createToastCountdown(7000), close);
  stack.append(card);
  setTimeout(() => card.remove(), 7000);
}

function restoreAt(list, id, index) {
  if (index >= 0 && !list.includes(id))
    list.splice(Math.min(index, list.length), 0, id);
}

function undoFavorite(type, id, index) {
  const d = draft;
  undoToast(t('Favorite removed.'), () => {
    if (draft !== d)
      throw Error(t('Settings session ended.'));
    restoreAt(d.favorites[type], id, index);
    renderCatalogue(type, type === 'tv' ? tvs : radios);
    renderGroups();
    renderRadioResults();
    renderTVResults();
    updateToolbar();
  });
}
const message = { set textContent(value) {
    notify(value);
  } };

function tooltip(b, label) {
  b.title = label;
  b.setAttribute('aria-label', label);
  return b;
}

function icon(b, kind) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', { search: 'M3 12H7L10 5L14 19L17 12H21', play: 'M8 5 L19 12 L8 19 Z', edit: 'M16 3 L21 8 L8 21 L3 21 L3 16 Z M13 6 L18 11', trash: 'M3 6H21 M9 6V3H15V6 M5 6L6 21H18L19 6 M10 10V17 M14 10V17', clear: 'M6 6L18 18 M18 6L6 18' }[kind]);
  svg.append(path);
  b.prepend(svg);
  return b;
}
const groupEditor = document.getElementById('groups-editor');
let tvs = [];
let radios = [];
let saved = null;
let draft = null;
let editing = false;
let saving = false;
let groupSnapshots = new Map();
let layoutScheduled = false;
let localeData;
let appInfo;
const languageSelect = document.getElementById('language-select');
const themeSelect = document.getElementById('theme-select');

function applyTheme() {
  const theme = (editing ? draft : saved)?.theme || 'system';
  document.documentElement.dataset.theme = theme;
  themeSelect.value = theme;
}

function t(key, values = {}) {
  const preference = (editing ? draft : saved)?.language || 'auto';
  const language = preference === 'auto' ? localeData.systemLanguage : preference;
  const text = localeData.dictionaries[language]?.[key] || localeData.dictionaries.en[key] || key.replace(/^\[[^\]]+\]\s*/, '');
  return text.replace(/\{(\w+)\}/g, (match, name) => Object.hasOwn(values, name) ? String(values[name]) : match);
}

function applyLanguage() {
  applyTheme();
  const preference = (editing ? draft : saved)?.language || 'auto';
  document.documentElement.lang = preference === 'auto' ? localeData.systemLanguage : preference;
  for (const el of document.querySelectorAll('[data-i18n]')) {
    el.textContent = t(el.dataset.i18n);
    if (el.tagName === 'BUTTON')
      tooltip(el, el.textContent);
    if (el.tagName === 'BUTTON') decorateButton(el, el.textContent, el.dataset.i18n);
  }
  for (const el of document.querySelectorAll('[data-i18n-title]'))
    tooltip(el, t(el.dataset.i18nTitle));
  document.getElementById('subtitle').textContent = editing ? t('Settings') : '';
  gear.hidden = true;
  power.hidden = false;
  power.textContent = editing ? '×' : '⏻';
  power.classList.toggle('view-close-button', editing);
  renderViewNavigation(document.getElementById("main-navigation"), editing ? "settings" : "home");
  gear.title = t('Settings') + ' (F4)';
  document.getElementById('guide-button').title = t('Programme guide') + ' (F2)';
  gear.setAttribute('aria-label', gear.title);
  power.title = editing ? `${t('Close')} (F12 / Esc)` : `${t('Exit EasyTV')} (F12)`;
  power.setAttribute('aria-label', power.title);
  renderRemoteReference();
  languageSelect.replaceChildren();
  for (const [code, label] of Object.entries(localeData.languages)) {
    const option = element('option', '', label);
    option.value = code;
    languageSelect.append(option);
  }
  languageSelect.value = preference === 'auto' ? localeData.systemLanguage : preference;
  window.easyTV.previewLanguage(editing ? preference : null);
  if (editing) {
    renderCatalogue('tv', tvs);
    renderCatalogue('radio', radios);
    renderGroups();
    renderRadioResults();
    renderTVResults();
  }
  renderHome();
  scheduleFit();
}

function element(tag, className = '', text = null) {
  const el = document.createElement(tag);
  if (className)
    el.className = className;
  if (text !== null)
    el.textContent = text;
  return el;
}

function button(label, action, className = '') {
  const b = element('button', className, label);
  b.type = 'button';
  b.addEventListener('click', action);
  if (label) {
    tooltip(b, label);
    if (label !== t('Watch')) decorateButton(b, label);
  }
  return b;
}

function fitLayout() {
  shell.style.zoom = '1';
  if (editing) {
    shell.style.width = '100%';
    const headerHeight = document.querySelector('body > .media-header').getBoundingClientRect().height;
    page.style.maxHeight = `${Math.max(100, window.innerHeight - headerHeight - 24)}px`;
    return;
  }
  shell.style.width = '';
  page.style.maxHeight = '';
  const margin = 12;
  const headerHeight = document.querySelector("body > .media-header").getBoundingClientRect().height;
  const scale = Math.max(0.01, Math.min((window.innerWidth - margin * 2) / shell.scrollWidth, (window.innerHeight - headerHeight - margin * 2) / shell.scrollHeight));
  shell.style.zoom = String(scale);
}

function scheduleFit() {
  if (layoutScheduled)
    return;
  layoutScheduled = true;
  requestAnimationFrame(() => {
    layoutScheduled = false;
    fitLayout();
  });
}

function channelButton(channel) {
  const b = button('', () => window.easyTV.openChannel(channel.id), 'channel');
  b.dataset.homeStation = `tv:${channel.id}`;
  b.title = channel.number == null ? channel.name : t('{name} — channel {number}', { name: channel.name, number: channel.number });
  b.setAttribute('aria-label', b.title);
  const logo = radioLogo(channel, 'channel-logo', 'tv');
  const keys = element('span', 'channel-number');
  for (const digit of String(channel.number ?? ""))
    keys.append(element('kbd', 'channel-key', digit));
  b.append(logo, keys);
  if (!channel.service) {
    const originalTitle = b.title;
    let request = 0;
    let timer;
    async function updateProgramme() {
      const token = ++request;
      try {
        const data = await window.easyTV.getEPGNowNext(channel.id);
        if (token !== request || !b.isConnected) return;
        const lang = document.documentElement.lang || 'en';
        b.title = [originalTitle,
          data?.current && `${t('Now')}: ${window.epgUI.line(data.current, lang)}`,
          data?.next && `${t('Next')}: ${window.epgUI.line(data.next, lang)}`
        ].filter(Boolean).join('\n');
      }
      catch { b.title = originalTitle; }
    }
    function begin() {
      clearInterval(timer);
      void updateProgramme();
      timer = setInterval(() => {
        if (!b.isConnected) { clearInterval(timer); return; }
        void updateProgramme();
      }, 15000);
    }
    function end() {
      if (b.matches(':hover, :focus')) return;
      clearInterval(timer);
      request++;
    }
    b.addEventListener('pointerenter', begin);
    b.addEventListener('focus', begin);
    b.addEventListener('pointerleave', end);
    b.addEventListener('blur', end);
  }
  return b;
}

function radioLogo(station, className, kind = 'radio') {
  const holder = element('span', className + ' radio-logo-holder');
  const fallback = element('span', kind === 'tv' ? 'channel-fallback' : 'radio-logo-fallback', kind === 'tv' ? station.name : '♫');
  const img = element('img');
  img.alt = '';
  img.draggable = false;
  img.hidden = true;
  holder.append(fallback, img);
  let attempted = false;

  async function recover() {
    if (attempted)
      return;
    attempted = true;
    try {
      const url = await window.easyTV.findStationLogo({ name: station.name, logo: station.logo, country: station.country || (kind === 'tv' && !station.source ? 'IT' : '') }, kind);
      if (url && holder.isConnected)
        img.src = url;
    }
    catch {
    }
  }
  img.addEventListener('load', () => {
    fallback.hidden = true;
    img.hidden = false;
    scheduleFit();
  });
  img.addEventListener('error', () => {
    img.hidden = true;
    fallback.hidden = false;
    recover();
    scheduleFit();
  });
  if (station.logo)
    img.src = /^https?:\/\//i.test(station.logo) ? station.logo : `../../assets/icons/${station.logo}`;
  else
    queueMicrotask(recover);
  return holder;
}

function radioButton(station) {
  const b = button('', () => window.easyTV.openRadio(station.id), 'channel');
  b.dataset.homeStation = `radio:${station.id}`;
  b.title = station.number == null ? station.name : t('{name} — channel {number}', { name: station.name, number: station.number });
  b.setAttribute('aria-label', b.title);
  b.append(radioLogo(station, 'channel-logo'), element('span', 'channel-name', station.name));
  const keys = element('span', 'channel-number');
  for (const digit of String(station.number ?? ''))
    keys.append(element('kbd', 'channel-key', digit));
  b.append(keys);
  return b;
}
let radioOffset = 0, radioQuery = {}, radioResults = [], radioMore = false;
let searchGeneration = 0, radioStatus = null;

function renderRadioResults() {
  const holder = document.getElementById('radio-results');
  holder.replaceChildren();
  document.getElementById('radio-more').hidden = !radioMore;
  document.getElementById('radio-status').textContent = radioStatus ? t(radioStatus.key, radioStatus.values) : '';
  if (!editing)
    return;
  for (const station of radioResults) {
    const row = element('div', 'catalogue-item');
    const selected = draft.favorites.radio.includes(station.id);
    const add = button('', async () => {
      if (!editing || saving)
        return;
      const session = draft;
      add.disabled = true;
      try {
        if (selected) {
          const i = draft.favorites.radio.indexOf(station.id);
          draft.favorites.radio.splice(i, 1);
          undoFavorite("radio", station.id, i);
        }
        else {
          const r = await window.easyTV.addRadio(station.id);
          if (!radios.some(x => x.id === r.id))
            radios.push(r);
          if (!editing || saving || draft !== session)
            return;
          if (!draft.favorites.radio.includes(r.id))
            draft.favorites.radio.push(r.id);
          let g = draft.groups.find(x => x.type === 'radio' && x.visible);
          if (!g) {
            g = { id: 'radio-' + Date.now(), name: t('Radio'), type: 'radio', visible: true, stationIds: [] };
            draft.groups.push(g);
          }
          if (!draft.groups.some(x => x.type === 'radio' && x.visible && x.stationIds.includes(r.id)))
            g.stationIds.push(r.id);
        }
        renderCatalogue('radio', radios);
        renderGroups();
        renderRadioResults();
      }
      catch (e) {
        radioStatus = { key: 'Error: {message}', values: { message: e.message } };
        renderRadioResults();
      }
      finally {
        add.disabled = false;
      }
    }, 'radio-add');
    add.classList.toggle('radio-remove', selected);
    add.append(element('span', 'yellow-star', '★'), document.createTextNode(' ' + (selected ? t('Remove from favorites') : t('Add to favorites'))));
    add.setAttribute('aria-pressed', String(selected));
    tooltip(add, selected ? t('Remove from favorites') : t('Add to favorites'));
    const preview = button('🔊 ' + t('Preview'), async () => {
      if (!editing || saving)
        return;
      const session = draft;
      try {
        const r = await window.easyTV.addRadio(station.id);
        if (!radios.some(x => x.id === r.id))
          radios.push(r);
        if (!editing || saving || draft !== session)
          return;
        renderCatalogue('radio', radios);
        renderGroups();
        await window.easyTV.openRadio(r.id, true);
      }
      catch (e) {
        radioStatus = { key: 'Error: {message}', values: { message: e.message } };
        renderRadioResults();
      }
    }, 'radio-preview');
    row.append(radioLogo(station, 'result-logo'), element('span', 'result-name', station.name + (station.genre ? ' · ' + station.genre.slice(0, 80) : '')), add, preview);
    holder.append(row);
  }
  scheduleFit();
}
let radioTimer, tvTimer;

function clearRadioSearch() {
  clearTimeout(radioTimer);
  ++searchGeneration;
  radioOffset = 0;
  radioQuery = {};
  radioResults = [];
  radioMore = false;
  radioStatus = null;
  document.getElementById('radio-name').value = '';
  document.getElementById('radio-country').value = 'IT';
  document.getElementById('radio-genre').value = '';
  document.getElementById('radio-search').disabled = document.getElementById('radio-more').disabled = false;
  renderRadioResults();
  document.getElementById('radio-name').focus();
}

async function searchRadio(next = false) {
  clearTimeout(radioTimer);
  const generation = ++searchGeneration;
  const search = document.getElementById('radio-search'), more = document.getElementById('radio-more');
  search.disabled = more.disabled = true;
  if (!next) {
    radioOffset = 0;
    radioQuery = { name: document.getElementById('radio-name').value, country: document.getElementById('radio-country').value, genre: document.getElementById('radio-genre').value };
  }
  try {
    const result = await window.easyTV.searchRadios({ ...radioQuery, offset: radioOffset });
    if (!editing || generation !== searchGeneration)
      return;
    radioResults = result.stations;
    radioOffset += 30;
    radioMore = result.more;
    radioStatus = radioResults.length ? null : { key: 'No stations found.' };
    renderRadioResults();
  }
  catch (e) {
    if (generation === searchGeneration && editing) {
      radioStatus = { key: 'Error: {message}', values: { message: e.message } };
      renderRadioResults();
    }
  }
  finally {
    if (generation === searchGeneration)
      search.disabled = more.disabled = false;
  }
}

let homeSelection = null;
function focusHomeSelection() {
  if (home.hidden || document.querySelector('dialog[open]')) return;
  const tiles = [...home.querySelectorAll('.channel')];
  (tiles.find(tile => tile.dataset.homeStation === homeSelection) || tiles[0])?.focus();
}

function renderHome() {
  home.replaceChildren();
  for (const group of saved.groups) {
    if (!group.visible)
      continue;
    const catalogue = group.type === 'tv' ? tvs : radios;
    const favorites = new Set(saved.favorites[group.type]);
    const stations = [...favorites]
      .filter(id => group.stationIds.includes(id))
      .map(id => catalogue.find(s => s.id === id)).filter(Boolean);
    if (!stations.length)
      continue;
    const section = element('section', 'group');
    const heading = element('h2', '', group.name);
    const grid = element('div', 'channels');
    for (const station of stations) {
      grid.append(group.type === 'radio' ? radioButton(station) : channelButton(station));
    }
    section.append(heading, grid);
    home.append(section);
  }
  if (!home.children.length)
    home.append(element('p', 'settings-description', t('No visible favorite channels. Open Settings to select one.')));
  scheduleFit();
}

function renderCatalogue(type, catalogue) {
  const holder = document.getElementById(`${type}-catalogue`);
  holder.replaceChildren();
  const selected = draft.favorites[type];
  const ordered = [...selected.map(id => catalogue.find(s => s.id === id)).filter(Boolean), ...catalogue.filter(s => !selected.includes(s.id))];

  function reorder(id, target) {
    const from = selected.indexOf(id);
    if (from < 0 || target < 0 || target >= selected.length || from === target)
      return;
    selected.splice(from, 1);
    selected.splice(target, 0, id);
    renderCatalogue(type, catalogue);
    updateToolbar();
    [...holder.querySelectorAll('.drag-handle')].find(el => el.dataset.stationId === id)?.focus();
  }
  for (const station of ordered) {
    const item = element('div', 'catalogue-item');
    const star = button(selected.includes(station.id) ? '★' : '☆', () => {
      const index = selected.indexOf(station.id);
      if (index >= 0) {
        selected.splice(index, 1);
        undoFavorite(type, station.id, index);
      }
      else {
        selected.push(station.id);
      }
      star.textContent = selected.includes(station.id) ? '★' : '☆';
      star.classList.toggle('favorite', selected.includes(station.id));
      star.setAttribute('aria-pressed', String(selected.includes(station.id)));
      message.textContent = '';
      renderCatalogue(type, catalogue);
      renderRadioResults();
      renderTVResults();
      updateToolbar();
      [...holder.querySelectorAll('.star-button')].find(el => el.dataset.stationId === station.id)?.focus();
    }, 'star-button');
    star.dataset.stationId = station.id;
    star.classList.toggle('favorite', selected.includes(station.id));
    star.setAttribute('aria-pressed', String(selected.includes(station.id)));
    tooltip(star, t('Favorite: {name}', { name: station.name }));
    if (selected.includes(station.id)) {
      const handle = button('☰', () => {
      }, 'drag-handle');
      handle.dataset.stationId = station.id;
      handle.title = t('Reorder favorites (Alt+Up/Down)');
      handle.setAttribute('aria-label', handle.title + ': ' + station.name);
      handle.draggable = true;
      const mime = 'application/x-easymedia-' + type;
      const clearMarks = () => holder.querySelectorAll('.drop-before, .drop-after').forEach(el => el.classList.remove('drop-before', 'drop-after'));
      const after = e => {
        const r = item.getBoundingClientRect();
        return e.clientX >= r.left + r.width / 2;
      };
      handle.addEventListener('dragstart', e => {
        e.dataTransfer.setData(mime, station.id);
        e.dataTransfer.effectAllowed = 'move';
        item.classList.add('dragging');
      });
      handle.addEventListener('dragend', () => {
        clearMarks();
        item.classList.remove('dragging');
      });
      item.addEventListener('dragover', e => {
        if (!e.dataTransfer.types.includes(mime))
          return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        clearMarks();
        if (!item.classList.contains('dragging'))
          item.classList.add(after(e) ? 'drop-after' : 'drop-before');
      });
      item.addEventListener('dragleave', e => {
        if (!item.contains(e.relatedTarget))
          item.classList.remove('drop-before', 'drop-after');
      });
      item.addEventListener('drop', e => {
        if (!e.dataTransfer.types.includes(mime))
          return;
        e.preventDefault();
        const id = e.dataTransfer.getData(mime);
        const from = selected.indexOf(id);
        let target = selected.indexOf(station.id) + (after(e) ? 1 : 0);
        if (from < target)
          target--;
        clearMarks();
        if (from >= 0)
          reorder(id, target);
      });
      handle.addEventListener('keydown', e => {
        if (e.altKey && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
          e.preventDefault();
          reorder(station.id, selected.indexOf(station.id) + (e.key === 'ArrowUp' ? -1 : 1));
        }
      });
      item.append(handle);
    }
    const name = element('span', 'catalogue-name');
    name.append(element('span', 'catalogue-label', station.name));
    if (station.number != null && String(station.number) !== '') {
      const keys = element('span', 'channel-number');
      for (const digit of String(station.number))
        keys.append(element('kbd', 'channel-key', digit));
      name.append(keys);
    }
    item.append(star, name);
    if (type === 'tv') {
      const select = element('select', 'tv-playback-mode');
      select.setAttribute('aria-label', t('Playback mode') + ': ' + station.name);
      for (const [value, label, description] of [['web', t('Web'), t('Official player')], ['direct', t('Direct'), t('Direct streaming')], ['auto', t('Auto'), t('Automatic fallback')]]) {
        if ((value === 'web' && !station.url) || (value === 'direct' && !station.directUrl) || (value === 'auto' && !(station.url && station.directUrl)))
          continue;
        const option = element('option', '', label);
        option.value = value;
        option.title = description;
        select.append(option);
      }
      const preferred = draft.tvPlayback?.[station.id] || (station.directUrl ? 'direct' : 'web');
      select.value = [...select.options].some(option => option.value === preferred) ? preferred : select.options[0]?.value || '';
      select.disabled = select.options.length <= 1;
      select.title = select.selectedOptions[0]?.title || t('Playback mode');
      select.onchange = () => {
        select.title = select.selectedOptions[0].title;
        draft.tvPlayback ||= {};
        draft.tvPlayback[station.id] = select.value;
        updateToolbar();
      };
      item.append(select);
    }
    if (type === 'tv') {
      const protectedReason = t('Original stations cannot be edited or deleted. You can remove them from favorites.');
      item.append(
        tvIconButton('play', t('Watch'), () => window.easyTV.previewTV(station.id)),
        ...(developerDiagnostics && station.directUrl && !station.service ? [tvIconButton('search', t('Stream diagnostics for recording'), async () => {
          await showStreamDiagnostics(station);
        })] : []),
        tvIconButton('edit', t('Edit channel'), () => editTV(station), false),
        tvIconButton('trash', t('Delete channel'), () => deleteTV(station), true, station.source ? '' : protectedReason)
      );
    }
    if (type === 'radio') {
      const protectedReason = t('Original stations cannot be edited or deleted. You can remove them from favorites.');
      item.append(
        tvIconButton('play', t('Preview'), () => window.easyTV.openRadio(station.id, true)),
        tvIconButton('edit', t('Edit station'), () => editRadio(station), false, station.editable ? '' : protectedReason),
        tvIconButton('trash', t('Delete station'), () => deleteRadio(station), true, station.editable && !station.original ? '' : protectedReason)
      );
    }
    holder.append(item);
  }
}

async function showStreamDiagnostics(station, input) {
  const dialog = element('dialog', 'stream-diagnostic-dialog');
  const heading = element('h2', '', `${t('Stream diagnostics')} — ${station.name}`);
  const content = element('div', 'stream-diagnostic-results');
  content.setAttribute('aria-live', 'polite');
  content.textContent = t('Checking stream...');
  const close = button(t('Close'), () => dialog.close());
  close.disabled = true;
  dialog.append(heading, content, close);
  dialog.addEventListener('cancel', event => {
    if (close.disabled) event.preventDefault();
  });
  dialog.addEventListener('keydown', event => event.stopPropagation());
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  const labels = {
    available: 'Video stream detected', unauthorized: 'Error: unauthorized',
    http: 'HTTP error', missing: 'FFprobe unavailable',
    timeout: 'Connection timeout', failed: 'Stream check failed'
  };
  const advice = {
    available: 'Video detected by FFprobe. A complete recording is not guaranteed.',
    unauthorized: 'The server refused access. Check authorized stream URLs. Viewing may still work in Auto or Web mode.',
    http: 'Check the stream URL and retry later.',
    missing: 'Install FFmpeg and FFprobe, then retry.',
    timeout: 'Check your internet connection and retry.',
    failed: 'Check the stream URL and format, then retry.'
  };
  try {
    const results = await window.easyTV.diagnoseStream(station.id, input);
    content.replaceChildren();
    for (const [i, result] of results.entries()) {
      const status = labels[result.status] ? result.status : 'failed';
      const prefix = results.length > 1 ? `${i + 1}: ` : '';
      const suffix = status === 'http' && result.http ? ` ${result.http}` : '';
      const row = element('section', 'stream-diagnostic-result');
      row.append(element('strong', status === 'available' ? 'diagnostic-success' : 'diagnostic-error', prefix + t(labels[status]) + suffix));
      row.append(element('p', '', t(advice[status])));
      content.append(row);
    }
    if (!results.length) throw Error('No results');
  } catch {
    content.replaceChildren(element('strong', 'diagnostic-error', t('Stream check failed')), element('p', '', t(advice.failed)));
  } finally {
    close.disabled = false;
    close.focus();
  }
}

function updateToolbar() {
  if (!draft)
    return;
  const normalize = value => JSON.stringify({
    language: value.language || 'auto',
    theme: value.theme || 'system',
    startupView: value.startupView || 'home',
    remote: normalizeRemoteConfig(value.remote),
    tvPlayback: Object.entries(value.tvPlayback || {}).sort(),
    favorites: Object.fromEntries(Object.entries(value.favorites).map(([k, v]) => [k, [...v]])),
    groups: value.groups.map(g => ({ ...g, stationIds: [...g.stationIds].sort() }))
  });
  const dirty = normalize(draft) !== normalize(saved);
  back.hidden = !dirty;
  save.hidden = !dirty;
  save.textContent = t('Save');
  save.classList.toggle('clean', !dirty);
  tooltip(save, save.textContent);
  tooltip(back, back.textContent);
}

let openGroupId = null;

function renderGroups(focusIndex = -1) {
  if (focusIndex >= 0) openGroupId = draft.groups[focusIndex]?.id || null;
  groupEditor.replaceChildren();
  draft.groups.forEach((group, index) => {
    const baseline = groupSnapshots.get(group.id);
    const card = element('section', 'group-editor');
    const header = element('div', 'group-accordion-header');
    const handle = button('☰', () => {}, 'drag-handle');
    tooltip(handle, t('Move up') + ' / ' + t('Move down') + ' (Alt+Up/Down)');
    handle.draggable = true;
    const toggle = button(group.name, () => { card.open = !card.open; }, 'group-accordion-toggle');
    const body = element('div', 'group-accordion-body');
    Object.defineProperty(card, 'open', {
      get: () => !body.hidden,
      set(value) {
        body.hidden = !value;
        toggle.setAttribute('aria-expanded', String(!!value));
        if (value) {
          openGroupId = group.id;
          closeOtherAccordions(groupsPanel);
          for (const other of groupEditor.children)
            if (other !== card) other.open = false;
        }
        else if (openGroupId === group.id) openGroupId = null;
      }
    });
    body.hidden = openGroupId !== group.id;
    toggle.setAttribute('aria-expanded', String(!body.hidden));
    header.append(handle, toggle);
    const mime = 'application/x-easymedia-group';
    const clearMarks = () => groupEditor.querySelectorAll('.group-drop-before, .group-drop-after').forEach(el => el.classList.remove('group-drop-before', 'group-drop-after'));
    const after = e => e.clientY > header.getBoundingClientRect().top + header.getBoundingClientRect().height / 2;
    handle.addEventListener('dragstart', e => {
      e.dataTransfer.setData(mime, group.id);
      e.dataTransfer.effectAllowed = 'move';
    });
    handle.addEventListener('dragend', clearMarks);
    card.addEventListener('dragover', e => {
      if (!e.dataTransfer.types.includes(mime)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      clearMarks();
      card.classList.add(after(e) ? 'group-drop-after' : 'group-drop-before');
    });
    card.addEventListener('dragleave', e => {
      if (!card.contains(e.relatedTarget)) clearMarks();
    });
    card.addEventListener('drop', e => {
      if (!e.dataTransfer.types.includes(mime)) return;
      e.preventDefault();
      clearMarks();
      const from = draft.groups.findIndex(g => g.id === e.dataTransfer.getData(mime));
      if (from < 0 || from === index) return;
      const target = index + (after(e) ? 1 : 0) - (from < index ? 1 : 0);
      const [moved] = draft.groups.splice(from, 1);
      draft.groups.splice(target, 0, moved);
      renderGroups();
    });
    handle.addEventListener('keydown', e => {
      if (e.altKey && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        move(e.key === 'ArrowUp' ? -1 : 1);
      }
    });
    const top = element('div', 'group-editor-top');
    const name = element('input', 'group-name');
    name.type = 'text';
    name.maxLength = 80;
    name.value = group.name;
    name.setAttribute('aria-label', t('Group name'));
    name.addEventListener('input', () => {
      group.name = name.value;
      toggle.textContent = group.name;
      updateActions();
    });
    const kind = element('span', 'group-type', t(group.type === 'tv' ? 'TV' : 'Radio').toUpperCase());
    top.append(name, kind);
    const controls = element('div', 'group-controls');
    const visibleLabel = element('label', 'visible-label');
    const visible = element('input');
    visible.type = 'checkbox';
    visible.checked = group.visible;
    visible.addEventListener('change', () => {
      group.visible = visible.checked;
      updateActions();
    });
    visibleLabel.append(visible, document.createTextNode(' ' + t('Show on Home')));
    controls.append(visibleLabel);
    const move = direction => {
      const other = index + direction;
      if (other < 0 || other >= draft.groups.length)
        return;
      [draft.groups[index], draft.groups[other]] = [draft.groups[other], draft.groups[index]];
      renderGroups();
    };
    const up = button('↑', () => move(-1));
    tooltip(up, t('Move up'));
    controls.append(up);
    const down = button('↓', () => move(1));
    tooltip(down, t('Move down'));
    controls.append(down);
    controls.append(button(t('Delete'), () => {
      const d = draft;
      const snapshot = groupSnapshots.get(group.id);
      undoToast(t("Group deleted."), () => {
        if (draft !== d)
          throw Error(t("Settings session ended."));
        if (!d.groups.some(g => g.id === group.id))
          d.groups.splice(Math.min(index, d.groups.length), 0, group);
        if (snapshot)
          groupSnapshots.set(group.id, snapshot);
        renderGroups();
        updateToolbar();
      });
      groupSnapshots.delete(group.id);
      draft.groups.splice(index, 1);
      openGroupId = null;
      renderGroups();
    }, 'delete-group'));
    const localCancel = button(t('Cancel'), () => {
      if (baseline)
        draft.groups[index] = structuredClone(baseline);
      else
        draft.groups.splice(index, 1);
      openGroupId = null;
      renderGroups();
    });
    const localSave = button(t('Save'), async () => {
      if (saving)
        return;
      if (!group.name.trim()) {
        name.focus();
        return;
      }
      group.name = group.name.trim();
      // Check whether there are pending changes unrelated
      // to the group currently being saved.
      const normalize = value => JSON.stringify({
        language: value.language || 'auto',
        theme: value.theme || 'system',
        tvPlayback: Object.entries(value.tvPlayback || {}).sort(),
        favorites: Object.fromEntries(Object.entries(value.favorites).map(([k, v]) => [k, [...v]])),
        groups: value.groups
          .filter(g => g.id !== group.id)
          .map(g => ({
          ...g,
          stationIds: [...g.stationIds].sort()
        }))
      });
      const otherChanges = normalize(draft) !== normalize(saved);
      // Start from the persistent preferences, not the draft.
      // This avoids saving unrelated pending modifications.
      const updated = structuredClone(saved);
      const savedGroup = structuredClone(group);
      const existingIndex = updated.groups.findIndex(g => g.id === group.id);
      if (existingIndex >= 0) {
        updated.groups[existingIndex] = savedGroup;
      }
      else {
        updated.groups.push(savedGroup);
      }
      saving = true;
      page.inert = true;
      localSave.disabled = true;
      localCancel.disabled = true;
      save.disabled = true;
      back.disabled = true;
      try {
        saved = await window.easyTV.savePreferences(updated);
        const persistedGroup = saved.groups.find(g => g.id === group.id);
        groupSnapshots.set(group.id, structuredClone(persistedGroup));
        if (!otherChanges) {
          // Everything is now saved. Synchronize the entire draft
          // with the persistent, normalized preferences.
          draft = structuredClone(saved);
          groupSnapshots = new Map(draft.groups.map(g => [
            g.id,
            structuredClone(g)
          ]));
          renderCatalogue('tv', tvs);
          renderCatalogue('radio', radios);
        }
        else {
          // Preserve unrelated unsaved modifications.
          draft.groups[index] = structuredClone(persistedGroup);
        }
        message.textContent = t('Group saved.');
        openGroupId = null;
        renderGroups();
        renderHome();
        updateToolbar();
      }
      catch (error) {
        console.error('EasyTV group save:', error);
        notify(t('Error: {message}', { message: error.message }), 'error');
      }
      finally {
        saving = false;
        page.inert = false;
        localSave.disabled = false;
        localCancel.disabled = false;
        save.disabled = false;
        back.disabled = false;
      }
    }, 'save-group');

    function updateActions() {
      const dirty = !baseline || JSON.stringify(group) !== JSON.stringify(baseline);
      localCancel.hidden = localSave.hidden = !dirty;
      updateToolbar();
    }
    controls.append(localCancel, localSave);
    updateActions();
    const members = element('div', 'members');
    const catalogue = group.type === 'tv' ? tvs : radios;
    for (const station of catalogue) {
      const label = element('label', 'member-choice');
      const check = element('input');
      check.type = 'checkbox';
      check.checked = group.stationIds.includes(station.id);
      check.addEventListener('change', () => {
        if (check.checked && !group.stationIds.includes(station.id))
          group.stationIds.push(station.id);
        if (!check.checked) {
          const d = draft, i = group.stationIds.indexOf(station.id);
          group.stationIds = group.stationIds.filter(id => id !== station.id);
          undoToast(t("Group member removed."), () => {
            if (draft !== d || !d.groups.includes(group))
              throw Error(t("Settings session ended."));
            restoreAt(group.stationIds, station.id, i);
            renderGroups();
            updateToolbar();
          });
        }
        updateActions();
      });
      label.append(check, document.createTextNode(` ${station.name}`));
      members.append(label);
    }
    if (!catalogue.length)
      members.append(element('span', 'settings-description', t('No stations found.')));
    body.append(top, controls, members);
    card.append(header, body);
    groupEditor.append(card);
  });
  updateToolbar();
  if (focusIndex >= 0)
    groupEditor.querySelectorAll('.group-name')[focusIndex]?.focus();
  scheduleFit();
}

function addGroup(type) {
  const id = `group-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  draft.groups.push({ id, name: type === 'tv' ? t('New TV group') : t('New radio group'),
    type, visible: true, stationIds: [] });
  renderGroups(draft.groups.length - 1);
}

function openSettings() {
  window.easyTV.listRecordings().then(value => { document.getElementById("auto-stop-immediate").checked = value.autoStopImmediate !== false; }).catch(() => {});
  draft = structuredClone(saved);
  document.getElementById('startup-view').value = draft.startupView || 'home';
  groupSnapshots = new Map(draft.groups.map(g => [g.id, structuredClone(g)]));
  document.getElementById("groups-panel").open = false;
  editing = true;
  window.easyTV.setSettingsScreenOpen(true);
  home.hidden = true;
  page.hidden = false;
  document.getElementById('subtitle').textContent = t('Settings');
  message.textContent = '';
  renderCatalogue('tv', tvs);
  renderCatalogue('radio', radios);
  renderGroups();
  updateToolbar();
  applyLanguage();
  if (!save.hidden) save.focus();
  scheduleFit();
}

function closeSettings() {
  endRemoteTest();
  closeRemoteWizard();
  if (saving)
    return;
  clearTimeout(radioTimer);
  clearTimeout(tvTimer);
  ++searchGeneration;
  ++tvGeneration;
  tvEl('tv-search').disabled = tvEl('tv-more').disabled = false;
  editTV();
  document.getElementById('radio-search').disabled = document.getElementById('radio-more').disabled = false;
  editing = false;
  window.easyTV.setSettingsScreenOpen(false);
  page.hidden = true;
  home.hidden = false;
  document.getElementById('subtitle').textContent = ''; 
  draft = null;
  applyLanguage();
  focusHomeSelection();
}

async function saveSettings() {
  if (saving)
    return;
  if (back.hidden) {
    closeSettings();
    return;
  }
  if (draft.groups.some(g => !g.name.trim())) {
    notify(t('Every group must have a name.'), 'warning');
    return;
  }
  saving = true;
  page.inert = true;
  save.disabled = true;
  back.disabled = true;
  try {
    saved = await window.easyTV.savePreferences(draft);
    radios = await window.easyTV.getRadios();
    tvs = await window.easyTV.getChannels();
    saving = false;
    closeSettings();
  }
  catch (error) {
    console.error('EasyTV settings:', error);
    notify(t('Error: {message}', { message: error.message }), 'error');
  }
  finally {
    saving = false;
    page.inert = false;
    save.disabled = false;
    back.disabled = false;
    if (editing)
      save.focus();
  }
}

let remoteTesting = false;
function renderRemoteReference() {
  const host = document.getElementById('remote-reference');
  const select = document.getElementById('remote-profile');
  const config = normalizeRemoteConfig((draft || saved)?.remote);
  const profiles = [...remotePresets(), ...config.custom];
  select.replaceChildren();
  for (const profile of profiles) {
    const option = element('option', '', profile.id === 'keyboard' ? t('Keyboard') : profile.name);
    option.value = profile.id;
    select.append(option);
  }
  const fresh = element('option', '', t('New…')); fresh.value = 'new'; select.append(fresh);
  select.value = profiles.some(p => p.id === config.active) ? config.active : 'keyboard';
  host.replaceChildren();
  for (const label of ['Remote button', 'Keyboard', 'Action']) host.append(element('strong', '', t(label)));
  const profile = profiles.find(p => p.id === select.value);
  for (const id of ['remote-rename','remote-delete']) document.getElementById(id).disabled = !profile.id.startsWith('custom-');
  for (const binding of profile.bindings) {
    const action = remoteActions.find(a => a[0] === binding.action);
    const label = action[0].startsWith('digit-') ? `${t('Number')} ${action[0].slice(6)}` : t(action[3]);
    host.append(element('span', '', binding.button), element('kbd', '', binding.key === ' ' ? 'Space' : binding.key), element('span', '', label));
  }
}
function endRemoteTest() {
  if (!remoteTesting) return;
  remoteTesting = false;
  window.easyTV.setRemoteTest(false);
  document.getElementById('remote-test').textContent = t('Test remote');
}
function setupRemoteTest() {
  const button = document.getElementById('remote-test');
  button.onclick = async () => {
    if (remoteTesting) { endRemoteTest(); return; }
    if (!await window.easyTV.setRemoteTest(true)) return;
    remoteTesting = true;
    button.textContent = t('Finish remote test');
    button.focus();
  };
  button.addEventListener('blur', endRemoteTest);
  window.addEventListener('blur', endRemoteTest);
  button.addEventListener('keydown', event => {
    if (!remoteTesting) return;
    if (event.key === 'Tab') { endRemoteTest(); return; }
    event.preventDefault(); event.stopPropagation();
    document.getElementById('remote-key').textContent = `${event.key} · ${event.code}${event.repeat ? ' · repeat' : ''}`;
  });
}

async function initialize() {
  const [channels, info, preferences, i18n] = await Promise.all([
    window.easyTV.getChannels(), window.easyTV.getAppInfo(), window.easyTV.getPreferences(), window.easyTV.getI18n()
  ]);
  tvs = channels;
  radios = await window.easyTV.getRadios();

  document.getElementById('radio-clear').addEventListener('click', clearRadioSearch);
  document.getElementById('radio-search').addEventListener('click', () => searchRadio());
  document.getElementById('radio-more').addEventListener('click', () => searchRadio(true));
  setupTV();
  setupManualRadio();
  setupDebounce();
  setupLogoSearch();
  for (const id of ['tv-clear', 'radio-clear', 'manual-clear', 'manual-radio-clear', 'toast-close'])
    icon(document.getElementById(id), 'clear');
  document.getElementById('toast-close').onclick = () => notify('');
  saved = preferences;
  localeData = i18n;
  setupRemoteTest();
  setupRemoteWizard();
  const remoteFile = document.getElementById('remote-import-file');
  document.getElementById('remote-import').onclick = () => remoteFile.click();
  remoteFile.onchange = async () => {
    const file = remoteFile.files[0];
    remoteFile.value = '';
    if (!file || !editing || saving) return;
    try {
      if (file.size > 65536) throw Error('Invalid remote profile');
      const source = await file.text();
      if (!editing || saving) return;
      draft.remote = importRemoteProfile(draft.remote, source, `custom-${crypto.randomUUID()}`);
      renderRemoteReference(); updateToolbar();
    } catch { window.alert(t('Invalid remote profile')); }
  };
  document.getElementById('remote-export').onclick = () => {
    const config = (draft || saved).remote;
    const url = URL.createObjectURL(new Blob([exportRemoteProfile(config)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url; link.download = 'easymedia-remote.json';
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  document.getElementById('remote-delete').onclick = () => {
    const config = normalizeRemoteConfig(draft.remote);
    if (!config.active.startsWith('custom-') || !window.confirm(t('Delete remote profile?'))) return;
    draft.remote = normalizeRemoteConfig({ active: 'keyboard', custom: config.custom.filter(p => p.id !== config.active) });
    renderRemoteReference(); updateToolbar();
  };
  document.getElementById('remote-rename').onclick = () => {
    const config = normalizeRemoteConfig(draft.remote);
    const profile = config.custom.find(p => p.id === config.active);
    if (!profile) return;
    const dialog = element('dialog', 'remote-wizard');
    const input = element('input'); input.value = profile.name; input.maxLength = 100;
    const save = element('button', '', t('Save'));
    const cancel = element('button', '', t('Cancel'));
    const close = () => { dialog.close(); dialog.remove(); };
    save.onclick = () => { if (!input.value.trim()) return; profile.name = input.value.trim(); draft.remote = normalizeRemoteConfig(config); close(); renderRemoteReference(); updateToolbar(); };
    cancel.onclick = close; dialog.oncancel = e => { e.preventDefault(); close(); };
    const controls = element('div', 'remote-wizard-controls');
    controls.append(save, cancel);
    dialog.append(input, controls); document.body.append(dialog); dialog.showModal(); input.focus();
  };
  document.getElementById('remote-profile').addEventListener('change', event => {
    if (!editing || saving) return;
    if (event.target.value === 'new') { document.getElementById('remote-setup').click(); return; }
    draft.remote = normalizeRemoteConfig({ ...draft.remote, active: event.target.value });
    renderRemoteReference();
    updateToolbar();
  });
  home.addEventListener('focusin', event => {
    if (event.target.dataset.homeStation) homeSelection = event.target.dataset.homeStation;
  });
  appInfo = info;
  const networkButton = document.getElementById('network-status');
  let networkState = navigator.onLine ? 'online' : 'offline';
  let networkGeneration = 0;
  let lastCheck = null;
  let checking = false;
  const networkKeys = {
    online: 'Network connection available',
    offline: 'No network connection',
    checking: 'Checking connection...',
    verified: 'Internet access verified',
    unreachable: 'Internet access could not be verified'
  };
  function renderNetwork() {
    const label = t(networkKeys[networkState]);
    networkButton.dataset.state = networkState;
    const wifi = '<path d="M3 9a14 14 0 0 1 18 0M6 13a9 9 0 0 1 12 0M9 17a4.5 4.5 0 0 1 6 0"/><circle cx="12" cy="20" r="1" fill="currentColor" stroke="none"/>';
    const shapes = {
      online: wifi,
      offline: wifi + '<path d="M3 3l18 18"/>',
      checking: '<path d="M12 4a8 8 0 1 1-8 8"/>',
      verified: wifi,
      unreachable: wifi
    };
    networkButton.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round">${shapes[networkState]}</svg>`;
    networkButton.title = [label, t('Click to check Internet access'), lastCheck && t('Last Internet check: {time}', { time: lastCheck.toLocaleTimeString(document.documentElement.lang || undefined) })].filter(Boolean).join('\n');
    networkButton.setAttribute('aria-label', networkButton.title);
    networkButton.setAttribute('aria-busy', String(checking));
    for (const button of document.querySelectorAll('.network-status-mirror')) syncNetworkButton(button);
  }
  function networkChanged() {
    networkGeneration++;
    networkState = navigator.onLine ? 'online' : 'offline';
    lastCheck = null;
    renderNetwork();
  }
  networkButton.onclick = async () => {
    if (checking) return;
    const generation = networkGeneration;
    checking = true;
    networkState = 'checking';
    renderNetwork();
    try {
      const result = await window.easyTV.networkRefresh();
      if (generation !== networkGeneration) return;
      networkState = navigator.onLine ? result : 'offline';
      lastCheck = new Date();
      notify(t(networkKeys[networkState]), networkState === 'verified' ? 'success' : 'warning');
    } catch (error) {
      if (generation !== networkGeneration) return;
      networkState = navigator.onLine ? 'unreachable' : 'offline';
      lastCheck = new Date();
      notify(t(networkKeys[networkState]), 'warning');
    } finally {
      checking = false;
      renderNetwork();
    }
  };
  window.addEventListener('online', networkChanged);
  window.addEventListener('offline', networkChanged);
  new MutationObserver(renderNetwork).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  renderNetwork();
  document.getElementById('startup-view').addEventListener('change', event => {
    if (!editing || saving) return;
    draft.startupView = event.target.value;
    updateToolbar();
  });
  themeSelect.addEventListener('change', () => {
    if (!editing || saving) return;
    draft.theme = themeSelect.value;
    applyTheme();
    updateToolbar();
  });
  languageSelect.addEventListener('change', () => {
    if (saving) {
      languageSelect.value = draft.language === 'auto' ? localeData.systemLanguage : draft.language;
      return;
    }
    draft.language = languageSelect.value;
    message.textContent = '';
    applyLanguage();
    updateToolbar();
  });
  document.getElementById('app-version').textContent = `${info.version} · build ${info.build} · ${info.date || "—"}`;
  document.title = `EasyMedia ${info.version} · build ${info.build}`;
  gear.addEventListener('click', () => editing ? closeSettings() : openSettings());
  back.addEventListener('click', closeSettings);
  document.getElementById('add-tv-group').addEventListener('click', () => addGroup('tv'));
  document.getElementById('add-radio-group').addEventListener('click', () => addGroup('radio'));
  save.addEventListener('click', saveSettings);
  for (const [id, action] of [['export-configuration', 'exportConfiguration'], ['import-configuration', 'importConfiguration']]) {
    document.getElementById(id).addEventListener('click', async () => {
      if (saving) return;
      saving = true;
      page.inert = true;
      try {
        if (await window.easyTV[action]() && action === 'exportConfiguration')
          notify(t('Configuration exported.'));
      }
      catch (error) {
        notify(t('Error: {message}', { message: error.message }), 'error');
      }
      finally {
        saving = false;
        page.inert = false;
      }
    });
  }
  document.getElementById('auto-stop-immediate').addEventListener('change', async event => {
    const input = event.target;
    input.disabled = true;
    try { await window.easyTV.setAutoStopImmediate(input.checked); }
    catch (error) { input.checked = !input.checked; notify(t('Error: {message}', { message: error.message }), 'error'); }
    finally { input.disabled = false; }
  });
  document.getElementById('choose-recording-folder').addEventListener('click', async () => {
    try {
      await window.easyTV.chooseRecordingFolder();
    } catch (error) {
      notify(t('Error: {message}', { message: error.message }), 'error');
    }
  });
  const epgRefresh = document.getElementById('refresh-epg');
  epgRefresh.addEventListener('click', async () => {
    epgRefresh.disabled = true;
    try {
      const result = await window.easyTV.refreshEPG();
      if (result.error) notify(t('Error: {message}', { message: result.error }), 'error');
      else notify(t('Programme guide updated: {count} programmes.', { count: result.programmes }));
    }
    catch (error) { notify(t('Error: {message}', { message: error.message }), 'error'); }
    finally { epgRefresh.disabled = false; }
  });
  const reset = document.getElementById('reset-profile');
  reset.addEventListener('click', async () => {
    if (saving)
      return;
    reset.disabled = true;
    try {
      await window.easyTV.resetProfile();
    }
    catch (error) {
      notify(t('Error: {message}', { message: error.message }), 'error');
    }
    finally {
      reset.disabled = false;
    }
  });
  power.addEventListener('click', async () => {
    if (editing) { window.navigateMediaView('home'); return; }
    power.disabled = true;
    try {
      await window.easyTV.requestPowerOff();
    }
    catch (error) {
      window.alert(t('Error: {message}', { message: error.message }));
    }
    finally {
      power.disabled = false;
    }
  });
  document.addEventListener('keydown', event => {
    if (!event.isTrusted || remoteTesting || remoteWizard || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.target.closest('input,textarea,select,[contenteditable=true]')) return;
    const action = remoteAction(saved?.remote, event.key);
    const key = ({ up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', ok: 'Enter' })[action];
    if (!key || key === event.key) return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (key === 'Enter') { if (!event.repeat) document.activeElement?.click(); return; }
    event.target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, repeat: event.repeat }));
  }, true);
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || document.querySelector('dialog[open]')) return;
    if (editing && event.key === 'Escape') {
      event.preventDefault();
      window.navigateMediaView('home');
      return;
    }
    if (!editing && !event.repeat && !event.ctrlKey && !event.altKey && !event.metaKey) {
      if (saved?.remote?.active !== 'strong' && event.key.toLowerCase() === 'g') { window.navigateMediaView('guide'); event.preventDefault(); return; }
      if (event.key.toLowerCase() === 'h') { home.querySelector('.channel')?.focus(); event.preventDefault(); return; }
    }
    if (!editing && event.key.startsWith('Arrow') && !remoteControls(document).includes(document.activeElement)) {
      home.querySelector('.channel')?.focus(); event.preventDefault(); return;
    }
    navigateRemoteFocus(event);
  });
  window.easyTV.onViewShortcut(view => window.navigateMediaView(view));
  window.easyTV.onSettingsShortcut(() => window.navigateMediaView(editing ? 'home' : 'settings'));
  window.easyTV.onMainFullscreenChanged(scheduleFit);
  window.addEventListener('resize', scheduleFit);
  applyLanguage();
  focusHomeSelection();
  document.fonts?.ready?.then(scheduleFit);
}
let tvResults = [], tvOffset = 0, tvMore = false, tvQuery = {}, tvGeneration = 0, manualId = null;
const tvEl = id => document.getElementById(id);

function tvError(e, id = 'tv-status') {
  notify(t('Error: {message}', { message: e.message }), 'error');
}

function upsertTV(c) {
  const i = tvs.findIndex(x => x.id === c.id);
  if (i < 0)
    tvs.push(c);
  else
    tvs[i] = c;
  return c;
}

function favoriteTV(c) {
  if (!draft.favorites.tv.includes(c.id))
    draft.favorites.tv.push(c.id);
  if (!draft.groups.some(g => g.type === 'tv' && g.visible && g.stationIds.includes(c.id))) {
    let g = draft.groups.find(g => g.type === 'tv' && g.visible);
    if (!g) {
      g = { id: 'tv-' + Date.now(), name: t('TV'), type: 'tv', visible: true, stationIds: [] };
      draft.groups.push(g);
    }
    g.stationIds.push(c.id);
  }
}

function refreshTV() {
  renderCatalogue('tv', tvs);
  renderGroups();
  renderTVResults();
  updateToolbar();
}

function renderTVResults() {
  const holder = tvEl('tv-results');
  holder.replaceChildren();
  tvEl('tv-more').hidden = !tvMore;
  if (!editing)
    return;
  for (const channel of tvResults) {
    for (const [i, v] of channel.variants.entries()) {
      const r = { ...channel, ...v };
      const c = tvs.find(x => x.directUrl === r.directUrl);
      const selected = c && draft.favorites.tv.includes(c.id);
      const row = element('div', 'catalogue-item');
      const add = button('★ ' + (selected ? t('Remove from favorites') : t('Add to favorites')), async () => {
        const d = draft;
        try {
          if (selected) {
            const i = d.favorites.tv.indexOf(c.id);
            d.favorites.tv.splice(i, 1);
            undoFavorite("tv", c.id, i);
          }
          else {
            const station = upsertTV(await window.easyTV.importTV(r.key));
            if (draft !== d)
              return;
            favoriteTV(station);
          }
          refreshTV();
        }
        catch (e) {
          tvError(e);
        }
      }, 'radio-add');
      add.classList.toggle('radio-remove', !!selected);
      const preview = button(t('Watch'), async () => {
        const d = draft;
        try {
          const station = upsertTV(await window.easyTV.importTV(r.key));
          if (draft !== d)
            return;
          refreshTV();
          await window.easyTV.previewTV(station.id);
        }
        catch (e) {
          tvError(e);
        }
      }, 'radio-preview');
      icon(preview, 'play');
      row.append(radioLogo(r, 'result-logo', 'tv'), element('span', 'result-name', [r.name, t('Stream {number} of {total}', { number: i + 1, total: channel.variants.length }), r.quality, r.insecure ? t('HTTP — not encrypted') : '', r.unknown ? t('Format unverified') : '', r.headers ? t('Custom headers required — unsupported') : ''].filter(Boolean).join(' · ')), add, preview);
      holder.append(row);
    }
  }
}

async function searchTV(next = false) {
  clearTimeout(tvTimer);
  const gen = ++tvGeneration;
  if (!next) {
    tvOffset = 0;
    tvQuery = { name: tvEl('tv-name').value, country: tvEl('tv-country').value, genre: tvEl('tv-genre').value };
  }
  tvEl('tv-search').disabled = tvEl('tv-more').disabled = true;
  try {
    const r = await window.easyTV.searchTVs({ ...tvQuery, offset: tvOffset });
    if (gen !== tvGeneration || !editing)
      return;
    tvResults = r.stations;
    tvMore = r.more;
    tvOffset += 30;
    tvEl('tv-status').textContent = tvResults.length ? '' : t('No stations found.');
    renderTVResults();
  }
  catch (e) {
    if (gen === tvGeneration)
      tvError(e);
  }
  finally {
    if (gen === tvGeneration)
      tvEl('tv-search').disabled = tvEl('tv-more').disabled = false;
  }
}
const manualFields = ['name', 'directUrl', 'number', 'logo', 'url'];

function editTV(c = null) {
  manualId = c?.id || null;
  const original = Boolean(c && !c.source && !c.service);
  tvEl('manual-reset-stream').hidden = !original;
  tvEl('manual-diagnose').hidden = !developerDiagnostics || Boolean(c?.service);
  tvEl('manual-preview').hidden = original;
  tvEl('manual-alternatives').value = (c?.alternativeUrls || []).join('\n');
  tvEl('manual-alternatives').readOnly = Boolean(c?.service);
  for (const k of manualFields) {
    const field = tvEl('manual-' + k);
    field.value = c?.[k] ?? '';
    field.readOnly = Boolean(c?.service && !c.source && k !== 'number') || (original && !['url', 'directUrl'].includes(k));
  }
  tvEl('manual-status').textContent = '';
  updateLogoPreview('tv');
  if (c) {
    tvEl('manual-tv-panel').open = true;
    tvEl('manual-name').focus();
  }
}

function tvIconButton(symbol, label, action, remove = false, reason = '') {
  const b = button('', reason ? () => notify(reason, 'info') : action, 'tv-icon' + (remove ? ' tv-delete' : ''));
  if (reason) {
    b.classList.add('protected-action');
    b.setAttribute('aria-disabled', 'true');
  }
  icon(b, symbol);
  return tooltip(b, reason ? label + ' — ' + reason : label);
}

async function deleteTV(c) {
  if (saving)
    return;
  const d = draft;
  const before = structuredClone(d);
  const snapshots = structuredClone(groupSnapshots);
  try {
    const result = await window.easyTV.deleteTV(c.id);
    saved = result.preferences;
    tvs = tvs.filter(x => x.id !== c.id);
    if (draft !== d)
      return;
    d.favorites.tv = d.favorites.tv.filter(x => x !== c.id);
    for (const g of d.groups)
      if (g.type === 'tv')
        g.stationIds = g.stationIds.filter(x => x !== c.id);
    for (const g of groupSnapshots.values())
      if (g.type === 'tv')
        g.stationIds = g.stationIds.filter(x => x !== c.id);
    delete d.tvPlayback?.[c.id];
    if (d.lastStation?.id === c.id && d.lastStation.type === 'tv')
      d.lastStation = null;
    if (manualId === c.id)
      editTV();
    refreshTV();
    undoToast(t('Channel deleted.'), async () => {
      const result2 = await window.easyTV.restoreTV(result.token);
      saved = result2.preferences;
      upsertTV(result2.channel);
      if (draft === d) {
        restoreAt(d.favorites.tv, c.id, before.favorites.tv.indexOf(c.id));
        for (const g of d.groups)
          restoreAt(g.stationIds, c.id, before.groups.find(x => x.id === g.id)?.stationIds.indexOf(c.id) ?? -1);
        for (const g of groupSnapshots.values())
          restoreAt(g.stationIds, c.id, snapshots.get(g.id)?.stationIds.indexOf(c.id) ?? -1);
        if (before.tvPlayback?.[c.id]) {
          d.tvPlayback ||= {};
          d.tvPlayback[c.id] = before.tvPlayback[c.id];
        }
        refreshTV();
      }
      renderHome();
    });
  }
  catch (e) {
    tvError(e, 'manual-status');
  }
}

function setupDebounce() {
  for (const type of ['tv', 'radio'])
    for (const field of ['name', 'country', 'genre'])
      tvEl(type + '-' + field).addEventListener('input', () => {
        if (!editing)
          return;
        if (type === 'tv') {
          clearTimeout(tvTimer);
          ++tvGeneration;
          tvEl('tv-search').disabled = false;
          tvEl('tv-more').disabled = true;
          tvTimer = setTimeout(() => {
            if (editing)
              searchTV();
          }, 500);
        }
        else {
          clearTimeout(radioTimer);
          ++searchGeneration;
          tvEl('radio-search').disabled = false;
          tvEl('radio-more').disabled = true;
          radioTimer = setTimeout(() => {
            if (editing)
              searchRadio();
          }, 500);
        }
      });
}

function setupTV() {
  tvEl('manual-diagnose').onclick = () => showStreamDiagnostics({ id: manualId, name: tvEl('manual-name').value }, {
    directUrl: tvEl('manual-directUrl').value.trim(),
    alternativeUrls: tvEl('manual-alternatives').value.split(/\r?\n/).map(v => v.trim()).filter(Boolean)
  });
  tvEl('manual-reset-stream').onclick = async () => {
    try {
      const c = upsertTV(await window.easyTV.resetTVStream(manualId));
      editTV(c);
      refreshTV();
      renderHome();
    } catch (e) {
      tvError(e, 'manual-status');
    }
  };
  tvEl('tv-search').onclick = () => searchTV();
  tvEl('tv-more').onclick = () => searchTV(true);
  tvEl('tv-clear').onclick = () => {
    clearTimeout(tvTimer);
    ++tvGeneration;
    tvResults = [];
    tvMore = false;
    tvOffset = 0;
    tvEl('tv-name').value = tvEl('tv-genre').value = '';
    tvEl('tv-country').value = 'IT';
    tvEl('tv-status').textContent = '';
    tvEl('tv-search').disabled = tvEl('tv-more').disabled = false;
    renderTVResults();
  };
  tvEl('manual-clear').onclick = () => {
    editTV();
    tvEl('manual-tv-panel').open = false;
  };
  tvEl('manual-preview').onclick = async () => {
    const d = draft;
    try {
      const input = Object.fromEntries(manualFields.map(k => [k, tvEl('manual-' + k).value.trim()]));
      input.alternativeUrls = tvEl('manual-alternatives').value.split(/\r?\n/).map(v => v.trim()).filter(Boolean);
      if (!input.directUrl && !input.url) {
        notify(t('At least one TV URL is required'), 'warning');
        return;
      }
      const c = upsertTV(await window.easyTV.saveTV(input, manualId));
      if (draft !== d)
        return;
      manualId = c.id;
      refreshTV();
      await window.easyTV.previewTV(c.id);
    }
    catch (e) {
      tvError(e, 'manual-status');
    }
  };
  tvEl('manual-save').onclick = async () => {
    const d = draft;
    try {
      const input = Object.fromEntries(manualFields.map(k => [k, tvEl('manual-' + k).value.trim()]));
      input.alternativeUrls = tvEl('manual-alternatives').value.split(/\r?\n/).map(v => v.trim()).filter(Boolean);
      const wasEdit = !!manualId;
      if (!input.directUrl && !input.url) {
        notify(t('At least one TV URL is required'), 'warning');
        return;
      }
      const c = upsertTV(await window.easyTV.saveTV(input, manualId));
      if (draft !== d)
        return;
      editTV();
      if (!wasEdit)
        favoriteTV(c);
      refreshTV();
      renderHome();
      tvEl('manual-tv-panel').open = false;
      message.textContent = t('Channel saved.');
    }
    catch (e) {
      tvError(e, 'manual-status');
    }
  };
}
let manualRadioId = null;
const manualRadioFields = ['name', 'url', 'number', 'logo', 'country', 'genre', 'frequency', 'homepage'];



function editRadio(station = null) {

  manualRadioId = station?.id || null;
  for (const k of manualRadioFields)
    tvEl('manual-radio-' + k).value = station?.[k] ?? '';
  updateLogoPreview('radio');
  if (station) {
    tvEl('manual-radio-panel').open = true;
    tvEl('manual-radio-name').focus();
  }
}

function refreshRadio() {
  renderCatalogue('radio', radios);
  renderGroups();
  renderRadioResults();
  updateToolbar();
}

function upsertRadio(s) {
  const i = radios.findIndex(x => x.id === s.id);
  if (i < 0)
    radios.push(s);
  else
    radios[i] = s;
  return s;
}

function favoriteRadio(s) {
  if (!draft.favorites.radio.includes(s.id))
    draft.favorites.radio.push(s.id);
  if (!draft.groups.some(g => g.type === 'radio' && g.visible && g.stationIds.includes(s.id))) {
    let g = draft.groups.find(g => g.type === 'radio' && g.visible);
    if (!g) {
      g = { id: 'radio-' + Date.now(), name: t('Radio'), type: 'radio', visible: true, stationIds: [] };
      draft.groups.push(g);
    }
    g.stationIds.push(s.id);
  }
}

function setupManualRadio() {
  tvEl('manual-radio-clear').onclick = () => {
    editRadio();
    tvEl('manual-radio-panel').open = false;
  };
  for (const preview of [true, false])
    tvEl(preview ? 'manual-radio-preview' : 'manual-radio-save').onclick = async () => {
      if (!editing || saving)
        return;
      const d = draft;
      const id = manualRadioId;
      const input = Object.fromEntries(manualRadioFields.map(k => [k, tvEl('manual-radio-' + k).value.trim()]));
      try {
        const s = upsertRadio(await window.easyTV.saveRadio(input, id));
        if (draft !== d)
          return;
        manualRadioId = s.id;
        if (preview) {
          refreshRadio();
          await window.easyTV.openRadio(s.id, true);
        }
        else {
          favoriteRadio(s);
          editRadio();
          tvEl('manual-radio-panel').open = false;
          refreshRadio();
          notify(t('Station saved.'));
        }
      }
      catch (e) {
        tvError(e);
      }
    };
}

async function deleteRadio(s) {
  if (saving)
    return;
  const d = draft, before = structuredClone(d), snapshots = structuredClone(groupSnapshots);
  try {
    const result = await window.easyTV.deleteRadio(s.id);
    saved = result.preferences;
    radios = radios.filter(x => x.id !== s.id);
    if (draft === d) {
      d.favorites.radio = d.favorites.radio.filter(x => x !== s.id);
      for (const g of [...d.groups, ...groupSnapshots.values()])
        if (g.type === 'radio')
          g.stationIds = g.stationIds.filter(x => x !== s.id);
      if (d.lastStation?.type === 'radio' && d.lastStation.id === s.id)
        d.lastStation = null;
      if (manualRadioId === s.id)
        editRadio();
      refreshRadio();
    }
    undoToast(t('Station deleted.'), async () => {
      const r = await window.easyTV.restoreRadio(result.token);
      saved = r.preferences;
      upsertRadio(r.station);
      if (draft === d) {
        restoreAt(d.favorites.radio, s.id, before.favorites.radio.indexOf(s.id));
        for (const g of d.groups)
          if (g.type === 'radio')
            restoreAt(g.stationIds, s.id, before.groups.find(x => x.id === g.id)?.stationIds.indexOf(s.id) ?? -1);
        for (const g of groupSnapshots.values())
          if (g.type === 'radio')
            restoreAt(g.stationIds, s.id, snapshots.get(g.id)?.stationIds.indexOf(s.id) ?? -1);
        refreshRadio();
      }
      renderHome();
    });
  }
  catch (e) {
    tvError(e);
  }
}

function updateLogoPreview(kind) {
  const prefix = kind === 'tv' ? 'manual-' : 'manual-radio-';
  const field = tvEl(prefix + 'logo'), holder = tvEl(prefix + 'logo-preview');
  if (!holder)
    return;
  clearTimeout(holder.previewTimer);
  const generation = (holder.previewGeneration || 0) + 1;
  holder.previewGeneration = generation;
  holder.replaceChildren();
  holder.hidden = true;
  const value = field.value.trim();
  if (!value)
    return;
  holder.previewTimer = setTimeout(() => {
    if (holder.previewGeneration !== generation)
      return;
    const img = element('img', 'manual-logo-image');
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    const status = element('span', 'manual-logo-status');
    const setStatus = key => {
      status.dataset.i18n = key;
      status.textContent = t(key);
    };
    const valid = () => holder.previewGeneration === generation;
    const failed = () => {
      if (!valid())
        return;
      img.remove();
      holder.prepend(element('span', 'manual-logo-fallback', kind === 'tv' ? '▣' : '♫'));
      setStatus('No logo found.');
    };
    img.onload = () => {
      if (valid())
        setStatus('Logo found.');
    };
    img.onerror = failed;
    holder.append(img, status);
    holder.hidden = false;
    setStatus('Logo URL');
    if (/^https?:\/\//i.test(value))
      img.src = value;
    else if (/^[\w .-]+$/.test(value) && !/\.\./.test(value))
      img.src = '../../assets/icons/' + encodeURIComponent(value);
    else
      failed();
  }, 250);
}

function setupLogoSearch() {
  for (const kind of ['tv', 'radio']) {
    const prefix = kind === 'tv' ? 'manual-' : 'manual-radio-';
    const b = tvEl(prefix + 'find-logo'), field = tvEl(prefix + 'logo'), name = tvEl(prefix + 'name');
    field.addEventListener('input', () => updateLogoPreview(kind));
    b.onclick = async () => {
      const value = name.value.trim(), old = field.value, d = draft, id = kind === 'tv' ? manualId : manualRadioId;
      if (field.readOnly)
        return;
      if (!value) {
        notify(t('Station name required'), 'warning');
        return;
      }
      b.disabled = true;
      try {
        const url = await window.easyTV.findStationLogo({ name: value, logo: old, country: kind === 'radio' ? tvEl(prefix + 'country').value : 'IT' }, kind, true);
        if (draft !== d || name.value.trim() !== value || field.value !== old || id !== (kind === 'tv' ? manualId : manualRadioId))
          return;
        if (url && url !== old.trim()) {
          field.value = url;
          updateLogoPreview(kind);
          if (old.trim()) {
            undoToast(t('Logo of {name} replaced.', { name: value }), () => {
              if (draft !== d || name.value.trim() !== value || field.value !== url || id !== (kind === 'tv' ? manualId : manualRadioId))
                throw Error(t('Settings session ended.'));
              field.value = old;
              updateLogoPreview(kind);
            }, t('Cancel'));
          }
          else
            notify(t('Logo found.'));
        }
        else
          notify(old.trim() ? t('No alternative logo found.') : t('No logo found.'), 'warning');
      }
      catch (e) {
        tvError(e);
      }
      finally {
        b.disabled = false;
      }
    };
  }
}
initialize().catch(error => console.error('EasyTV initialization:', error));

const accordionPanels = ['tv-search-panel', 'manual-tv-panel', 'radio-search-panel', 'manual-radio-panel', 'groups-panel'].map(id => document.getElementById(id));

function closeOtherAccordions(active) {
  if (active !== groupsPanel)
    for (const card of groupEditor.children) card.open = false;
  for (const panel of accordionPanels)
    if (panel !== active && panel.open)
      panel.open = false;
}

for (const kind of ['tv', 'radio']) {
  const search = document.getElementById(`${kind}-search-panel`);
  const manual = document.getElementById(`manual-${kind}-panel`);
  for (const panel of [search, manual]) {
    const toggle = panel.querySelector('.accordion-toggle');
    const content = panel.querySelector('.accordion-content');
    content.hidden = true;
    Object.defineProperty(panel, 'open', {
      get: () => !content.hidden,
      set(value) {
        content.hidden = !value;
        toggle.setAttribute('aria-expanded', String(!!value));
        if (value) {
          closeOtherAccordions(panel);

        }
      }
    });
    toggle.onclick = () => { panel.open = !panel.open; };
  }
}

const groupsPanel = document.getElementById("groups-panel");
groupsPanel.addEventListener("toggle", () => {
  if (groupsPanel.open)
    closeOtherAccordions(groupsPanel);
});

let remoteWizard = null;
function closeRemoteWizard() {
  if (!remoteWizard) return;
  clearTimeout(remoteWizard.timer);
  const dialog = remoteWizard.dialog;
  remoteWizard = null;
  dialog.close();
  dialog.remove();
  renderRemoteReference();
  window.easyTV.setRemoteTest(false);
}

function setupRemoteWizard() {
  document.getElementById('remote-setup').onclick = async () => {
    if (!editing || saving || remoteWizard) return;
    endRemoteTest();
    if (!await window.easyTV.setRemoteTest(true)) return;
    if (!editing || saving || remoteWizard) { window.easyTV.setRemoteTest(false); return; }
    const config = normalizeRemoteConfig(draft.remote);
    const fresh = document.getElementById('remote-profile').value === 'new';
    const preset = [...remotePresets(), ...config.custom].find(p => p.id === config.active);
    const preserve = !fresh && !!preset?.id.startsWith('custom-');
    if (config.custom.length >= 50 && !preserve) {
      window.easyTV.setRemoteTest(false);
      renderRemoteReference();
      window.alert(t('Remote profile limit reached'));
      return;
    }
    const dialog = element('dialog', 'remote-wizard remote-grid-wizard');
    const steps = remoteSetupSteps(preset, !fresh);
    const state = { dialog, steps, index: 0, name: preserve ? preset.name : '', review: false };
    remoteWizard = state;
    document.body.append(dialog);
    dialog.addEventListener('cancel', event => { event.preventDefault(); closeRemoteWizard(); });
    const actionLabel = step => `${t(step.label)}${step.digit ? ` ${step.digit}` : ''}`;
    const select = index => { state.index = index; state.review = false; render(); };
    const advance = () => {
      if (state.index < steps.length - 1) state.index++;
      else state.review = true;
      render();
    };
    const render = () => {
      clearTimeout(state.timer); state.timer = null;
      const previousScroll = dialog.querySelector('.remote-action-grid')?.scrollTop || 0;
      dialog.replaceChildren();
      const heading = element('h3', '', t('IR Setup'));
      const intro = element('p', 'remote-grid-intro', t('Select each action to assign a button on your remote. If the button name does not match your remote, you can change it. Some buttons can be assigned to different actions, such as left and volume down, or down and channel down. In menus they navigate; in the playback window they adjust volume or change channels.'));
      const count = element('div', 'remote-grid-count', `${steps.filter(s => s.key).length} / ${steps.length}`);
      const capture = element('div', 'remote-capture remote-grid-capture', state.review ? t('Review remote configuration') : t('Press a remote button'));
      capture.tabIndex = 0;
      const message = element('div', 'remote-grid-message');
      message.setAttribute('role', 'status');
      dialog.append(heading, intro, count, capture, message);
      const grid = element('div', 'remote-action-grid');
      let activeCard;
      const inputs = [];
      for (const [index, step] of steps.entries()) {
        const card = element('div', 'remote-action-card');
        const active = !state.review && index === state.index;
        card.classList.toggle('current', active);
        if (active) activeCard = card;
        const choose = element('button', 'remote-action-label', actionLabel(step));
        choose.type = 'button';
        choose.setAttribute('aria-pressed', String(active));
        choose.onclick = () => select(index);
        const name = element('input', 'remote-keycap');
        name.value = step.button; name.maxLength = 80;
        name.setAttribute('aria-label', `${t('Remote button')}: ${actionLabel(step)}`);
        name.classList.toggle('assigned', !!step.key);
        name.oninput = () => { step.button = name.value; validate(); };
        name.onkeydown = event => {
          if (event.key === 'Enter') { event.preventDefault(); select(index); }
        };
        card.append(choose, name);
        card.onclick = event => { if (event.target === card) select(index); };
        inputs.push({ step, name });
        grid.append(card);
      }
      dialog.append(grid);
      const controls = element('div', 'remote-wizard-controls');
      const button = (label, fn) => {
        const b = element('button', '', t(label)); b.type = 'button'; b.onclick = fn; controls.append(b); return b;
      };
      let save, profileName;
      function validate() {
        const invalid = steps.some(s => s.key && !s.button.trim());
        for (const { step, name } of inputs) name.setAttribute('aria-invalid', String(!!step.key && !step.button.trim()));
        if (save) save.disabled = invalid || !state.name.trim() || !steps.some(s => s.key);
        return !invalid;
      }
      if (state.review) {
        profileName = element('input'); profileName.maxLength = 100; profileName.value = state.name;
        const label = element('label', '', t('Remote name')); label.append(profileName); dialog.append(label);
        profileName.oninput = () => { state.name = profileName.value; validate(); };
        button('Back', () => select(state.index));
        save = button('Save', () => {
          if (!validate() || !state.name.trim()) return;
          const profile = { id: preserve ? preset.id : `custom-${crypto.randomUUID()}`, name: state.name.trim(), bindings: steps.filter(s => s.key).map(({action,key,button}) => ({action,key,button})) };
          const result = normalizeRemoteConfig({ active: profile.id, custom: [...config.custom.filter(p => p.id !== profile.id), profile] });
          if (result.custom.find(p => p.id === profile.id)?.bindings.length !== profile.bindings.length) {
            message.textContent = t('Invalid remote profile'); return;
          }
          draft.remote = result;
          closeRemoteWizard(); renderRemoteReference(); updateToolbar();
        });
      } else {
        const back = button('Back', () => select(state.index - 1)); back.disabled = state.index === 0;
        button('Skip', () => { steps[state.index].key = ''; advance(); });
        button('Finish', () => { state.review = true; render(); });
      }
      button('Cancel', closeRemoteWizard);
      dialog.append(controls);
      capture.onclick = () => capture.focus({ preventScroll: true });
      capture.onkeydown = event => {
        if (state.review || event.key === 'Tab') return;
        event.preventDefault(); event.stopPropagation();
        if (event.repeat || state.timer || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || ['Control','Alt','Shift','Meta','Unidentified','Dead'].includes(event.key)) return;
        const current = steps[state.index];
        if (!current.button.trim()) { message.textContent = t('Remote button name required'); return; }
        const result = assignRemoteSetupKey(steps, state.index, event.key);
        if (result.conflict) { message.textContent = `${t('Key already assigned')}: ${actionLabel(result.conflict)}`; return; }
        if (!result.assigned) return;
        activeCard.querySelector('.remote-keycap').classList.add('assigned');
        count.textContent = `${steps.filter(s => s.key).length} / ${steps.length}`;
        message.classList.add('registered');
        message.textContent = t('Key registered');
        state.timer = setTimeout(advance, 1000);
      };
      validate();
      grid.scrollTop = previousScroll;
      if (activeCard) {
        capture.focus({ preventScroll: true });
        activeCard.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } else profileName?.focus({ preventScroll: true });
    };
    dialog.showModal(); render();
  };
}
