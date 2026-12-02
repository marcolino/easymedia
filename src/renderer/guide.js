(() => {
  const dialog = document.createElement('dialog');
  dialog.id = 'epg-guide';
  document.body.append(dialog);
  const make = (tag, cls, text) => {
    const el = document.createElement(tag);
    el.className = cls || '';
    if (text)
      el.textContent = text;
    return el;
  };
  let reservations = [];
  let recordings = { entries: [], folder: "" };
  let recordingChannels = new Set();
  let recordingPanel = false;
  const startingRecordings = new Map();
  const stoppingRecordings = new Map();

  function showStarting(button, label = t('Record now')) {
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    const width = button.getBoundingClientRect().width;
    if (width) button.style.minWidth = `${width}px`;
    const spinner = make('span', 'record-start-spinner');
    spinner.setAttribute('aria-hidden', 'true');
    spinner.style.cssText = 'display:inline-block;width:1em;height:1em;box-sizing:border-box;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;vertical-align:middle;margin-right:.4em';
    button.replaceChildren(spinner, document.createTextNode(label));
    spinner.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 750, iterations: Infinity });
  }

  let data, day, filter = true, selected, timer, generation = 0;
  const lang = () => document.documentElement.lang;
  const time = ms => new Intl.DateTimeFormat(lang(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms);
  const midnight = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return +d; };
  const nextDay = ms => { const d = new Date(ms); d.setDate(d.getDate() + 1); return +d; };
  const button = (label, fn) => { const b = make('button', '', label); b.type = 'button'; b.title = label; b.onclick = fn; decorateButton(b, label); return b; };

  function warnRecording(status) {
    if (!status || !dialog.open) return;
    const labels = { unauthorized: 'Error: unauthorized', timeout: 'Connection timeout',
      missing: 'FFprobe unavailable', http: 'HTTP error', failed: 'Stream check failed' };
    const warning = make('dialog', 'stream-diagnostic-dialog');
    warning.append(make('h2', '', t('Recording stream warning')),
      make('strong', 'diagnostic-error', t(labels[status] || labels.failed)),
      make('p', '', t('Recording requested. The stream may be unavailable; check the recording status later.')),
      button(t('Close'), () => warning.close()));
    warning.addEventListener('close', () => warning.remove(), { once: true });
    warning.addEventListener('keydown', e => e.stopPropagation());
    document.body.append(warning);
    warning.showModal();
  }

  function closeButton() {
    const b = button('×', close);
    b.className = 'guide-close';
    b.title = t('Close guide');
    b.setAttribute('aria-label', b.title);
    return b;
  }
  const days = () => {
    const result = [];
    for (let d = midnight(Date.now()); d < data.end && result.length < 31; d = nextDay(d))
      result.push(d);
    return result.length ? result : [midnight(Date.now())];
  };

  function render(jump = false) {
    const old = dialog.querySelector('.guide-scroll');
    const restoreFocus = !old || old.contains(document.activeElement);
    const scroll = old ? [old.scrollLeft, old.scrollTop] : [0, 0];
    dialog.replaceChildren();
    const header = make('div', 'guide-header');
    header.classList.add('media-header');
    const brand = document.getElementById('media-brand').cloneNode(true);
    brand.removeAttribute('id');
    brand.querySelector('#app-version').removeAttribute('id');
    const actions = make('div', 'header-actions');
    actions.append(make('span', 'current-clock'));
    header.append(brand, make('h2', 'media-page-title', t('TV Guide')), actions);
    const date = make('select');
    date.title = t('Programme date');
    for (const d of days()) {
      const o = make('option', '', new Intl.DateTimeFormat(lang(), { dateStyle: 'full' }).format(d));
      o.value = d;
      date.append(o);
    }
    date.value = day;
    date.onchange = () => { day = +date.value; selected = null; render(true); };
    const iconButton = (label, symbol, fn) => {
      const b = make('button', 'header-button');
      b.append(make('span', symbol === '×' ? '' : 'raised-header-icon', symbol));
      b.type = 'button';
      b.title = label;
      b.setAttribute('aria-label', label);
      b.onclick = fn;
      return b;
    };
    const dateControl = make('div', 'guide-date-control');
    const dateIcon = make('span', 'header-button');
    dateIcon.append(make('span', 'raised-header-icon', '▦'));
    dateIcon.setAttribute('aria-hidden', 'true');
    date.title = `${t('Programme date')}: ${date.selectedOptions[0]?.textContent || ''}`;
    date.setAttribute('aria-label', t('Programme date'));
    dateControl.append(dateIcon, date);
    actions.append(
      dateControl,
      iconButton(t('Current time'), '◷', () => { day = midnight(Date.now()); selected = null; render(true); }),
      iconButton(filter ? t('All TV channels') : t('Favorites only'), filter ? '▤' : '★', () => { filter = !filter; selected = null; render(); }),
      iconButton(t('Recordings'), '●', showRecordings),
      iconButton(t('Close guide'), '×', close)
    );
    dialog.append(header);
    updateClocks();
    const viewport = make('div', 'guide-scroll');
    dialog.append(viewport);
    const end = nextDay(day), scale = 1 / 10000, width = (end - day) * scale;
    const rows = data.rows.filter(r => !filter || (r.aliases || [r.id]).some(id => saved.favorites.tv.includes(id)));
    const timeline = make('div', 'guide-row guide-timeline');
    timeline.append(make('div', 'guide-channel', t('Channel number')));
    const ticks = make('div', 'guide-track');
    ticks.style.width = width + 'px';
    for (let ms = day; ms < end; ms += 1800000) {
      const tick = make('span', 'guide-tick', time(ms));
      tick.style.left = (ms - day) * scale + 'px';
      ticks.append(tick);
    }
    timeline.append(ticks);
    viewport.append(timeline);
    const cells = [];
    for (const row of rows) {
      const line = make('div', 'guide-row');
      line.append(make('div', 'guide-channel', `${row.number ?? ''} ${row.name}`));
      const track = make('div', 'guide-track');
      track.style.width = width + 'px';
      line.append(track);
      viewport.append(line);
      const items = row.programmes.filter(p => p.start < end && p.stop > day);
      if (!items.length)
        track.append(make('span', 'guide-empty', t('No programme information')));
      for (const p of items) {
        const key = `${row.id}:${p.start}:${p.stop}`;
        const recorded = recordings.entries.some(r => r.channelId === row.id && r.start === p.start && ['pending', 'recording'].includes(r.status));
        const b = button((recorded ? '● ' : '') + (reservations.some(r => r.id === `${row.id}:${p.start}`) ? '◷ ' : '') + window.epgUI.title(p, lang()), () => choose(cell));
        const cell = { key, row, p, b };
        cells.push(cell);
        b.className = 'guide-programme';
        b.classList.toggle('guide-recorded', recorded);
        b.style.left = (Math.max(day, p.start) - day) * scale + 'px';
        b.style.width = Math.max(1, (Math.min(end, p.stop) - Math.max(day, p.start)) * scale) + 'px';
        b.title = [window.epgUI.line(p, lang()), p.epgProvider && `EPG: ${p.epgProvider}`].filter(Boolean).join('\n');
        b.classList.toggle('guide-current', p.start <= Date.now() && Date.now() < p.stop);
        b.ondblclick = () => { if (!editing && p.start <= Date.now() && Date.now() < p.stop)
          watch(row); };
        track.append(b);
      }
    }
    if (Date.now() >= day && Date.now() < end)
      for (const track of viewport.querySelectorAll('.guide-track')) {
        const marker = make('div', 'guide-now');
        marker.style.left = (Date.now() - day) * scale + 'px';
        track.append(marker);
      }
    const details = make('div', 'guide-details');
    dialog.append(details);

    function choose(cell, focus = false) {
      recordingPanel = false;
      details.classList.remove('recordings-panel');
      selected = cell.key;
      for (const c of cells)
        c.b.classList.toggle('guide-selected', c === cell);
      details.replaceChildren(make('strong', '', `${cell.row.name} · ${window.epgUI.line(cell.p, lang())}`));
      const descriptions = cell.p.desc || [];
      details.append(make('p', '', (descriptions.find(v => v.lang === lang()) || descriptions[0])?.text || ''));
      const programmeActions = make('div', 'recording-actions programme-recording-actions');
      details.append(programmeActions);
      if (cell.p.stop > Date.now() && recordingChannels.has(cell.row.id)) {
        const existing = recordings.entries.find(r => r.channelId === cell.row.id && r.start === cell.p.start && ['pending', 'recording'].includes(r.status));
        const label = existing ? t(existing.status === 'recording' ? 'Stop recording' : 'Cancel recording') : cell.p.start > Date.now() ? t('Schedule recording') : t('Record now');
        const starting = !existing && cell.p.start <= Date.now();
        const recordButton = button(label, async () => {
          if (startingRecordings.has(cell.key)) return;
          recordButton.disabled = true;
          let loadingTimer;
          if (starting || existing?.status === 'recording') {
            startingRecordings.set(cell.key, { label, since: Date.now() });
            loadingTimer = setTimeout(() => showStarting(recordButton, label), 150);
          }
          try {
            recordings = existing
              ? await (existing.status === 'recording' ? window.easyTV.stopRecording(existing.id) : window.easyTV.cancelRecording(existing.id))
              : cell.p.start > Date.now() ? await scheduleRecording(cell) : await window.easyTV.addRecording(cell.row.id, cell.p.start);
            if (dialog.open && !recordingPanel) render();
            if (!existing) warnRecording(recordings.streamWarning);
          }
          catch {
            details.append(make('p', '', t('Recording failed: check FFmpeg and destination folder')));
            recordButton.disabled = false;
            if (startingRecordings.has(cell.key)) {
              recordButton.textContent = label;
              decorateButton(recordButton, label);
              recordButton.removeAttribute('aria-busy');
            }
          } finally {
            clearTimeout(loadingTimer);
            if (startingRecordings.has(cell.key)) {
              startingRecordings.delete(cell.key);
              if (dialog.open && !recordingPanel && selected === cell.key && !recordButton.isConnected) render();
            }
          }
        });
        recordButton.disabled = !!existing?.stopRequested || startingRecordings.has(cell.key);
        const operation = startingRecordings.get(cell.key);
        if (operation) {
          const remaining = Math.max(0, 150 - (Date.now() - operation.since));
          setTimeout(() => {
            if (recordButton.isConnected && startingRecordings.get(cell.key) === operation)
              showStarting(recordButton, operation.label);
          }, remaining);
        }
        programmeActions.append(recordButton);
      }
      const recordingsButton = button(t('Go to recordings'), showRecordings);
      recordingsButton.classList.add('go-to-recordings');
      programmeActions.append(recordingsButton);
      if (false && cell.p.start > Date.now()) {
        const id = `${cell.row.id}:${cell.p.start}`;
        const booked = reservations.some(r => r.id === id);
        programmeActions.append(button(booked ? t('Cancel scheduled viewing') : t('Schedule viewing'), async () => {
          try {
            reservations = booked
              ? await window.easyTV.removeScheduledViewing(id)
              : await window.easyTV.addScheduledViewing(cell.row.id, cell.p.start);
            render();
          }
          catch (error) {
            details.append(make('p', '', t('Unable to schedule viewing: check overlapping programmes')));
          }
        }));
      }
      if (focus) {
        cell.b.focus({ preventScroll: true });
        const bounds = viewport.getBoundingClientRect();
        const rect = cell.b.getBoundingClientRect();
        const left = bounds.left + timeline.firstElementChild.offsetWidth;
        const right = bounds.left + viewport.clientWidth;
        const top = bounds.top + timeline.offsetHeight;
        const bottom = bounds.top + viewport.clientHeight;
        if (rect.left < left || rect.right > right) {
          viewport.scrollLeft += rect.width > right - left || rect.left < left
            ? rect.left - left : rect.right - right;
        }
        if (rect.top < top)
          viewport.scrollTop += rect.top - top;
        else if (rect.bottom > bottom)
          viewport.scrollTop += rect.bottom - bottom;
      }
    }
    const initial = cells.find(c => c.key === selected) || cells.find(c => c.p.start <= Date.now() && Date.now() < c.p.stop) || cells[0];
    if (initial)
      choose(initial);
    dialog.onkeydown = e => {
      if (e.target.closest('.recording-repeat')) return;
      if (e.key === 'F4' || e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
        return;
      }
      if (e.target.tagName === 'SELECT' && e.key.startsWith('Arrow'))
        return;
      if (e.key === 'Home') {
        e.preventDefault();
        day = midnight(Date.now());
        selected = null;
        render(true);
        return;
      }
      if (['PageUp', 'PageDown'].includes(e.key)) {
        e.preventDefault();
        const ds = days();
        day = ds[Math.max(0, Math.min(ds.length - 1, ds.indexOf(day) + (e.key === 'PageUp' ? -1 : 1)))];
        selected = null;
        render(true);
        return;
      }
      if (e.key === 'Enter' && e.target.classList.contains('guide-programme')) {
        e.preventDefault();
        const c = cells.find(x => x.key === selected);
        if (c)
          choose(c);
        return;
      }
      if (!e.key.startsWith('Arrow'))
        return;
      const c = cells.find(x => x.key === selected);
      if (!c)
        return;
      e.preventDefault();
      const same = cells.filter(x => x.row === c.row);
      let target;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        target = same[same.indexOf(c) + (e.key === 'ArrowLeft' ? -1 : 1)];
      else {
        const step = e.key === 'ArrowUp' ? -1 : 1;
        const anchor = Math.max(day, c.p.start);
        for (let i = rows.indexOf(c.row) + step; i >= 0 && i < rows.length; i += step) {
          const candidates = cells.filter(x => x.row === rows[i]);
          if (!candidates.length)
            continue;
          target = candidates.find(x => x.p.start <= anchor && anchor < x.p.stop) || candidates.sort((a, b) => Math.abs(a.p.start - anchor) - Math.abs(b.p.start - anchor))[0];
          break;
        }
      }
      if (target)
        choose(target, true);
    };
    viewport.scrollLeft = jump ? (day === midnight(Date.now()) ? Math.max(0, (Date.now() - day) * scale - 120) : 0) : scroll[0];
    viewport.scrollTop = jump ? 0 : scroll[1];
    if (initial && (jump || restoreFocus))
      choose(initial, true);
  }

  async function scheduleRecording(cell) {
    const form = make('dialog', 'recording-repeat');
    const mode = make('select');
    for (const [value, label] of [['once', 'Only this broadcast'], ['forever', 'All future broadcasts'], ['period', 'Broadcasts within dates']]) {
      const option = make('option', '', t(label));
      option.value = value;
      mode.append(option);
    }
    const from = make('input');
    const until = make('input');
    const date = new Date(cell.p.start);
    const pad = n => String(n).padStart(2, '0');
    from.type = until.type = 'date';
    from.value = until.value = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    const fromLabel = make('label', '', t('From date'));
    const untilLabel = make('label', '', t('Until date'));
    fromLabel.append(from);
    untilLabel.append(until);
    mode.onchange = () => {
      fromLabel.hidden = mode.value === 'once';
      untilLabel.hidden = mode.value !== 'period';
    };
    mode.onchange();
    form.append(make('h2', '', t('Schedule recording')), mode, fromLabel, untilLabel);
    const actions = make('div', 'recording-actions');
    form.append(actions);
    dialog.append(form);
    return new Promise(resolve => {
      form.addEventListener('close', () => { form.remove(); resolve(recordings); }, { once: true });
      actions.append(button(t('Cancel'), () => form.close()));
      const submit = button(t('Schedule recording'), async () => {
        if (submit.disabled) return;
        showStarting(submit, t('Schedule recording'));
        actions.firstElementChild.disabled = true;
        try {
          recordings = await window.easyTV.addRecording(cell.row.id, cell.p.start,
            mode.value === 'once' ? null : { from: from.value, until: mode.value === 'period' ? until.value : null });
          form.close();
        } catch {
          form.append(make('p', '', t('Recording failed: check FFmpeg and destination folder')));
          submit.disabled = false;
          submit.removeAttribute('aria-busy');
          submit.textContent = t('Schedule recording');
          decorateButton(submit, t('Schedule recording'));
          actions.firstElementChild.disabled = false;
        }
      });
      actions.append(submit);
      form.addEventListener('keydown', e => e.stopPropagation());
      form.addEventListener('cancel', e => { e.stopPropagation(); if (submit.disabled) e.preventDefault(); });
      form.showModal();
    });
  }

  function ruleDate(value) {
    const locale = { it: 'it-IT', en: 'en-GB', fr: 'fr-FR', de: 'de-DE' }[lang()] || 'en-GB';
    return new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(value + 'T12:00:00'));
  }

  function showRecordings() {
    recordingPanel = true;
    const panel = dialog.querySelector('.guide-details');
    panel.classList.add('recordings-panel');
    panel.replaceChildren(make('strong', '', t('Recordings')));
    const actions = make('div', 'recording-actions');
    panel.append(actions);
    renderDeleteToasts(panel);
    actions.append(button(t('Programme guide'), () => {
      recordingPanel = false;
      render();
    }));
    actions.append(button(t('Open recording folder'), async () => {
      const error = await window.easyTV.openRecordingFolder();
      if (error) panel.append(make('p', '', error));
    }));
    panel.append(make('h3', 'recording-section', t('Recurring rules')));
    if (!recordings.rules?.length) {
      panel.append(make('p', '', t('No recurring rules. Choose a future programme and select all future broadcasts or a date range.')));
    }

    for (const rule of recordings.rules || []) {
      const line = make('div', 'guide-reservation');
      line.append(make('span', '', `${ruleDate(rule.from)} – ${rule.until ? ruleDate(rule.until) : t('All future broadcasts')} · ${rule.name} · ${rule.title}`));
      line.append(button(t('Delete recurring rule'), async () => {
        recordings = await window.easyTV.removeRecordingRule(rule.id);
        showRecordings();
      }));
      panel.append(line);
    }
    const labels = {
      pending: t('Pending recording'),
      recording: t('Recording in progress'),
      completed: t('Recording completed'),
      failed: t('Recording failed'),
      partial: t('Partial recording'),
      missed: t('Recording missed'),
      cancelled: t('Recording cancelled'),
      stopped: t('Recording stopped')
    };
    const shortLabels = {
      completed: t('Completed'),
      failed: t('Failed'),
      partial: t('Partial'),
      missed: t('Missed'),
      cancelled: t('Cancelled'),
      stopped: t('Stopped')
    };
    const groups = [
      ['Pending recordings', recordings.entries.filter(e => ['pending', 'recording'].includes(e.status))],
      ['Past recordings', recordings.entries.filter(e => !['pending', 'recording'].includes(e.status))]
    ];

    for (const [heading, entries] of groups) {
      panel.append(make('h3', 'recording-section', t(heading)));
      if (!entries.length) panel.append(make('p', '', t('No recordings')));
      for (const entry of [...entries].reverse()) {
        const line = make('div', 'guide-reservation');
        const past = heading === 'Past recordings';
        if (past) {
          line.classList.add('past-recording');
          const badge = make('span', 'recording-status', shortLabels[entry.status] || entry.status);
          badge.dataset.status = entry.status;
          line.append(badge);
        }
        const description = `${recordingRange(entry.recordStart ?? entry.start, entry.recordStop ?? entry.stop, lang())} · ${entry.name} · ${entry.title}`;
        line.append(make('span', 'recording-description', past ? description : `${description} · ${labels[entry.status]}`));
        const rowActions = make('div', 'recording-actions');
        line.append(rowActions);
        if (['pending', 'recording'].includes(entry.status)) {
          const stopButton = button(t(entry.status === 'recording' ? 'Stop recording' : 'Cancel recording'), async () => {
            if (stoppingRecordings.has(entry.id)) return;
            stopButton.disabled = true;
            let loadingTimer;
            if (entry.status === 'recording') {
              stoppingRecordings.set(entry.id, Date.now());
              loadingTimer = setTimeout(() => showStarting(stopButton, t('Stop recording')), 150);
            }
            try {
              recordings = entry.status === 'recording'
                ? await window.easyTV.stopRecording(entry.id)
                : await window.easyTV.cancelRecording(entry.id);
            } catch {
              panel.append(make('p', '', t('Recording unavailable')));
            } finally {
              clearTimeout(loadingTimer);
              stoppingRecordings.delete(entry.id);
              if (dialog.open && recordingPanel) showRecordings();
            }
          });
          stopButton.disabled = !!entry.stopRequested || stoppingRecordings.has(entry.id);
          if (stoppingRecordings.has(entry.id)) {
            const since = stoppingRecordings.get(entry.id);
            setTimeout(() => {
              if (stopButton.isConnected && stoppingRecordings.get(entry.id) === since)
                showStarting(stopButton, t('Stop recording'));
            }, Math.max(0, 150 - (Date.now() - since)));
          }
          rowActions.append(stopButton);
        }
        if (!['pending', 'recording'].includes(entry.status)) {
          const play = button(t('Play recording'), async () => {
            try {
              const error = await window.easyTV.playRecording(entry.id);
              if (error) throw Error(error);
            }
            catch {
              panel.append(make('p', '', t('Recording unavailable')));
            }
          });
          play.disabled = !entry.playable;
          rowActions.append(play);
        }
        {
          rowActions.append(button(t('Delete'), async () => {
            try {
              recordings = await window.easyTV.deleteRecording(entry.id);
              showRecordings();
            } catch {
              panel.append(make('p', '', t('Unable to delete recording')));
            }
          }));
        }
        panel.append(line);
      }
    }
  }

  function renderDeleteToasts(panel) {
    const stack = make('div', 'recording-delete-toasts');
    for (const job of recordings.pendingDeletes || []) {
      const toast = make('div', 'undo-toast');
      toast.append(make('span', '', `${t('Recording queued for deletion')}: ${job.title}`));
      const undo = button(t('Undo deletion'), async () => {
        recordings = await window.easyTV.undoRecordingDelete(job.id);
        showRecordings();
      });
      undo.disabled = Date.now() >= job.deadline;
      const progress = make('div', 'recording-delete-progress');
      const fill = make('div', 'recording-delete-fill');
      progress.append(fill);
      const remaining = Math.max(0, Math.min(7000, job.deadline - Date.now()));
      fill.animate([{ transform: `scaleX(${remaining / 7000})` }, { transform: 'scaleX(0)' }], { duration: remaining, fill: 'forwards', easing: 'linear' });
      const close = button('×', async () => {
        close.disabled = undo.disabled = true;
        recordings = await window.easyTV.commitRecordingDelete(job.id);
        if (dialog.open && recordingPanel) showRecordings();
      });
      close.title = t('Delete now');
      close.setAttribute('aria-label', close.title);
      toast.append(undo, close, progress);
      stack.append(toast);
    }
    panel.append(stack);
  }

  setInterval(async () => {
    if (!dialog.open || !recordingPanel) return;
    try {
      const next = await window.easyTV.listRecordings();
      if (JSON.stringify(next) !== JSON.stringify(recordings)) {
        recordings = next;
        if (dialog.open && recordingPanel) showRecordings();
      }
    } catch { /* The regular guide refresh handles connection errors. */ }
  }, 1000);

  function showReservations() {
    recordingPanel = false;
    const panel = dialog.querySelector('.guide-details');
    panel.replaceChildren(make('strong', '', t('Scheduled viewing')));
    if (!reservations.length)
      panel.append(make('p', '', t('No scheduled viewing')));
    for (const entry of reservations) {
      const line = make('div', 'guide-reservation');
      line.append(make('span', '', `${new Date(entry.start).toLocaleString(lang())} · ${entry.name} · ${entry.title}`));
      line.append(button(t('Cancel scheduled viewing'), async () => {
        reservations = await window.easyTV.removeScheduledViewing(entry.id);
        render();
        showReservations();
      }));
      panel.append(line);
    }
  }

  function watch(row) { if (editing)
    return; close(); window.easyTV.openChannel(row.id); }

  function close() { dialog.querySelector('.recording-repeat[open]')?.close(); recordingPanel = false; generation++; clearInterval(timer); if (dialog.open)
    dialog.close(); window.easyTV.setGuideOpen(false); document.getElementById('guide-button').focus(); }

  async function refresh(first = false) { if (dialog.querySelector('.recording-repeat[open]')) return; const token = ++generation; try {
    const [result, bookings, recordList, stations] = await Promise.all([
      window.easyTV.getEPGGuide(),
      window.easyTV.listScheduledViewing(),
      window.easyTV.listRecordings(),
      window.easyTV.getChannels()
    ]);
    recordings = recordList;
    recordingChannels = new Set(stations.filter(c => c.directUrl && !c.service).map(c => c.id));
    if (token !== generation || !dialog.open)
      return;
    data = result;
    reservations = bookings;
    const restoreRecordings = recordingPanel;
    render(first);
    if (restoreRecordings) showRecordings();
  }
  catch (e) {
    if (token === generation && dialog.open)
      dialog.replaceChildren(make('p', '', t('Error: {message}', { message: e.message })), closeButton());
  } }

  function toggle() { if (dialog.open) {
    close();
    return;
  } if (!saved || saving)
    return; day = midnight(Date.now()); selected = null; dialog.replaceChildren(make('p', '', t('Programme guide')), closeButton()); dialog.showModal(); window.easyTV.setGuideOpen(true); void refresh(true); timer = setInterval(() => void refresh(), 60000); }
  dialog.addEventListener('keydown', e => { if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    close();
  } });
  dialog.addEventListener('cancel', e => { e.preventDefault(); close(); });
  document.getElementById('guide-button').onclick = toggle;
  window.easyTV.onGuideShortcut(toggle);
  window.easyTV.onSettingsShortcut(() => { if (dialog.open)
    close(); });
})();
