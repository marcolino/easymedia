'use strict';

const api = window.recordingsPopup;
const rows = document.getElementById('rows');
const error = document.getElementById('error');
const paths = {
  play: 'M8 5v14l11-7z', stop: 'M6 6h12v12H6z',
  delete: 'M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7',
  seen: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6'
};
const symbols = { recording: '⏺', completed: '✓', partial: '◑', stopped: '✓', failed: '⚠', missed: '⚠', pending: '◷', cancelled: '×' };
let signature = '';
let busy = false;
let refreshing = false;

function button(entry, action) {
  const element = document.createElement('button');
  element.type = 'button';
  element.title = action.label;
  element.setAttribute('aria-label', action.label);
  element.disabled = !action.enabled;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', paths[action.key]);
  svg.append(path);
  element.append(svg);
  element.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    element.disabled = true;
    error.textContent = '';
    const loadingTimer = action.key === 'stop' ? setTimeout(() => {
      element.setAttribute('aria-busy', 'true');
      path.setAttribute('d', 'M12 3a9 9 0 1 0 9 9');
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', '2');
      svg.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 750, iterations: Infinity });
    }, 150) : null;
    try {
      await api.action(entry.id, action.key);
    } catch (e) {
      error.textContent = e.message;
    } finally {
      clearTimeout(loadingTimer);
      busy = false;
      signature = '';
      await refresh();
    }
  });
  return element;
}

async function refresh() {
  if (busy || refreshing) return;
  refreshing = true;
  try {
    const model = await api.list();
    renderUndo(model);
    const next = JSON.stringify(model);
    if (next === signature || busy) return;
    signature = next;
    document.documentElement.dataset.theme = model.theme;
    document.getElementById('title').textContent = model.title;
    document.getElementById('fresh').textContent = model.fresh;
    const close = document.getElementById('close');
    close.title = model.close;
    close.setAttribute('aria-label', model.close);
    const fragment = document.createDocumentFragment();
    for (const entry of model.entries) {
      const row = document.createElement('div');
      row.className = 'recording';
      const status = document.createElement('span');
      status.className = 'status ' + (entry.status === 'recording' ? 'recording-status' : entry.status);
      if (entry.status === 'partial') {
        status.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 2 A10 10 0 0 0 12 22 Z" fill="currentColor"/></svg>';
      } else {
        status.textContent = symbols[entry.status] || '?';
      }
      status.title = entry.detail;
      status.setAttribute('aria-label', entry.detail);
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = `${entry.name} · ${entry.title}${entry.fresh ? ' · ' + entry.newLabel : ''}`;
      name.title = `${name.textContent} · ${entry.detail}`;

      const actions = document.createElement('div');
      actions.className = 'actions';
      for (const action of entry.actions) actions.append(button(entry, action));
      const date = document.createElement('span');
      date.className = 'recording-date';
      date.textContent = entry.date;
      const diagnostic = document.createElement('span');
      diagnostic.className = 'http-error';
      diagnostic.textContent = entry.errorLabel || '';
      diagnostic.title = entry.detail;
      row.append(status, date, name, diagnostic, actions);
      fragment.append(row);
    }
    if (!model.entries.length) fragment.append(document.createTextNode(model.empty));
    rows.replaceChildren(fragment);
  } catch (e) {
    error.textContent = e.message;
  } finally {
    refreshing = false;
  }
}

document.getElementById('close').addEventListener('click', () => api.action(null, 'close'));
void refresh();
setInterval(refresh, 1000);

function renderUndo(model) {
  const stack = document.getElementById('delete-toasts');
  const signature = JSON.stringify([model.pendingDeletes, model.undo, model.deleted]);
  if (stack.dataset.signature === signature) {
    return;
  }
  stack.dataset.signature = signature;
  stack.replaceChildren();
  for (const job of model.pendingDeletes || []) {
    const toast = document.createElement('div');
    toast.className = 'delete-toast';
    const label = document.createElement('span');
    label.textContent = `${model.deleted}: ${job.title}`;
    const undo = document.createElement('button');
    undo.textContent = model.undo;
    undo.disabled = Date.now() >= job.deadline;
    undo.onclick = async () => {
      await api.action(job.id, 'undo');
      await refresh();
    };
    const progress = document.createElement('div');
    progress.className = 'delete-countdown';
    const fill = document.createElement('div');
    progress.append(fill);
    const remaining = Math.max(0, Math.min(7000, job.deadline - Date.now()));
    fill.animate([{ transform: `scaleX(${remaining / 7000})` }, { transform: 'scaleX(0)' }], { duration: remaining, fill: 'forwards', easing: 'linear' });
    const close = document.createElement('button');
    close.textContent = '×';
    close.title = model.deleteNow;
    close.setAttribute('aria-label', model.deleteNow);
    close.onclick = async () => {
      close.disabled = undo.disabled = true;
      await api.action(job.id, 'commit-delete');
      await refresh();
    };
    toast.append(label, undo, close, progress);
    stack.append(toast);
  }
}
