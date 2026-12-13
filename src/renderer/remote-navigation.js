function remoteDirectionTarget(origin, candidates, key) {
  const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
  if (!direction) return -1;
  const [dx, dy] = direction;
  let best = -1, score = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const x = candidates[i].x - origin.x, y = candidates[i].y - origin.y;
    const forward = x * dx + y * dy;
    if (forward <= 1) continue;
    const cross = Math.abs(x * dy - y * dx);
    const cost = forward + cross * 3 + cross * cross / forward;
    if (cost < score) { score = cost; best = i; }
  }
  return best;
}

function remoteControls(root) {
  return [...root.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, a[href], [tabindex="0"]')]
    .filter(node => (!node.classList.contains('guide-programme') || node.classList.contains('guide-selected')) && node.getClientRects().length && !node.closest('[hidden], [inert]') && getComputedStyle(node).visibility !== 'hidden');
}

function navigateRemoteFocus(event, root = document) {
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key) || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  if (event.target.closest('input:not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable="true"]')) return false;
  const controls = remoteControls(root);
  const current = document.activeElement;
  const rect = node => { const r = node.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  let next;
  if (!controls.includes(current)) next = controls[0];
  else {
    const candidates = controls.filter(node => node !== current);
    next = candidates[remoteDirectionTarget(rect(current), candidates.map(rect), event.key)];
  }
  if (next && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
    const row = next.closest('[data-recording-id]');
    if (row && row !== current?.closest('[data-recording-id]')) next = row.querySelector('[data-recording-play]') || next;
  }
  if (next) { event.preventDefault(); next.focus(); next.scrollIntoView({ block: 'nearest', inline: 'nearest' }); return true; }
  return false;
}

function captureRemoteFocus(root) {
  const node = document.activeElement;
  if (!root.contains(node)) return null;
  const row = node.closest('[data-recording-id]');
  const scope = row || root;
  const controls = remoteControls(scope);
  return { id: row?.dataset.recordingId, index: controls.indexOf(node), label: node.getAttribute('aria-label') || node.title || node.textContent };
}

function restoreRemoteFocus(root, focus) {
  if (!focus || focus.index < 0) return;
  const scope = focus.id ? [...root.querySelectorAll('[data-recording-id]')].find(row => row.dataset.recordingId === focus.id) : root;
  if (!scope) return;
  const controls = remoteControls(scope);
  const atIndex = controls[focus.index];
  const label = node => node.getAttribute('aria-label') || node.title || node.textContent;
  const target = atIndex && label(atIndex) === focus.label ? atIndex : controls.find(node => label(node) === focus.label);
  (target || atIndex)?.focus({ preventScroll: true });
}

function restoreGuideProgramme(cells, selection, now) {
  const identity = key => key.slice(0, key.lastIndexOf(':'));
  return cells.find(cell => cell.key === selection) ||
    cells.find(cell => selection && identity(cell.key) === identity(selection)) ||
    cells.find(cell => cell.p.start <= now && now < cell.p.stop) || cells[0];
}

if (typeof module !== 'undefined') module.exports = { remoteDirectionTarget, restoreGuideProgramme };
