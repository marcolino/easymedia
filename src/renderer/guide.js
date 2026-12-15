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
    const warning = make('dialog', 'stream-diagnostic-dialog');
    warning.append(make('h2', '', t('Warning')),
      make('p', '', t('The stream check failed just now. The stream may be unavailable; check the recording status later. The recording is still scheduled.')),
      button(t('Close'), () => warning.close()));
    warning.addEventListener('close', () => warning.remove(), { once: true });
    warning.addEventListener('keydown', e => e.stopPropagation());
    document.body.append(warning);
    warning.showModal();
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
      const b = make('button', 'guide-action-button');
      const icon = make('span', 'raised-header-icon', symbol);
      icon.setAttribute('aria-hidden', 'true');
      b.append(icon, make('span', '', label));
      b.type = 'button';
      b.title = label;
      b.setAttribute('aria-label', label);
      b.onclick = fn;
      return b;
    };
    const dateControl = make('div', 'guide-date-control');
    const dateIcon = make('span', 'guide-action-button');
    dateIcon.innerHTML = '<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18M8 14h2M14 14h2M8 17h2"/></svg>';
    dateIcon.setAttribute('aria-hidden', 'true');
    date.title = `${t('Programme date')}: ${date.selectedOptions[0]?.textContent || ''}`;
    date.setAttribute('aria-label', t('Programme date'));
    dateIcon.append(make('span', '', t('Programme date')));
    dateControl.append(dateIcon, date);
    actions.append(make('nav', 'view-navigation'), make('span', 'current-clock'), makeNetworkButton(), makeCloseViewButton());
    const guideActions = make('div', 'guide-view-actions');
    guideActions.append(
      dateControl,
      iconButton(t('Current time'), '◷', () => { day = midnight(Date.now()); selected = null; render(true); }),
      iconButton(filter ? t('All TV channels') : t('Favorites only'), filter ? '▤' : '★', () => { filter = !filter; selected = null; render(); })
    );
    renderViewNavigation(actions.querySelector("nav"), recordingPanel ? "recordings" : "guide");
    dialog.append(header, guideActions);
    guideActions.hidden = recordingPanel;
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
        const recorded = !!recordingProgrammeState(recordings.entries, row.id, p.start).active;
        const b = button((recorded ? '● ' : '') + (reservations.some(r => r.id === `${row.id}:${p.start}`) ? '◷ ' : '') + window.epgUI.title(p, lang()), () => choose(cell));
        const cell = { key, row, p, b };
        cells.push(cell);
        b.className = 'guide-programme';
        b.addEventListener('focus', () => { if (!recordingPanel && selected !== cell.key) choose(cell); });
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
      const live = cell.p.start <= Date.now() && Date.now() < cell.p.stop;
      const watchButton = button(t('Watch now'), () => {
        if (cell.p.start <= Date.now() && Date.now() < cell.p.stop) watch(cell.row);
      });
      watchButton.disabled = !live;
      programmeActions.append(watchButton);
      watchButton.dataset.liveStart = cell.p.start;
      watchButton.dataset.liveStop = cell.p.stop;
      if (recordingChannels.has(cell.row.id)) {
        const state = recordingProgrammeState(recordings.entries, cell.row.id, cell.p.start);
        const existing = state.active || (live && recordings.entries.find(r => r.channelId === cell.row.id && r.status === 'recording'));
        if (state.failure && !existing) {
          const error = make('div', 'guide-recording-error', `${t('Recording impossible')}: ${t(state.failure.error || 'Recording failed')}`);
          error.setAttribute('role', 'status');
          details.append(error);
        }
        const label = existing ? t(existing.status === 'recording' ? 'Stop recording' : 'Cancel recording') : t('Schedule recording');
        const starting = false;
        const recordButton = button(label, async () => {
          if (startingRecordings.has(cell.key)) return;
          recordButton.disabled = true;
          let loadingTimer;
          if (starting || existing?.status === 'recording') {
            startingRecordings.set(cell.key, { label, since: Date.now() });
            loadingTimer = setTimeout(() => showStarting(recordButton, label), 150);
          }
          try {
            const result = existing
              ? await (existing.status === 'recording' ? window.easyTV.stopRecording(existing.id) : window.easyTV.cancelRecording(existing.id))
              : await scheduleRecording(cell);
            if (!result) {
              recordButton.disabled = false;
              return;
            }
            const { streamWarning, ...state } = result;
            recordings = state;
            if (dialog.open && !recordingPanel) render();
            else if (dialog.open && recordingPanel) showRecordings();
            if (!existing) warnRecording(streamWarning);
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
        recordButton.disabled = (!existing && cell.p.stop <= Date.now()) || !!existing?.stopRequested || startingRecordings.has(cell.key);
        const operation = startingRecordings.get(cell.key);
        if (operation) {
          const remaining = Math.max(0, 150 - (Date.now() - operation.since));
          setTimeout(() => {
            if (recordButton.isConnected && startingRecordings.get(cell.key) === operation)
              showStarting(recordButton, operation.label);
          }, remaining);
        }
        if (!existing) {
          const immediate = button(t('Record now'), async () => {
            if (startingRecordings.has(cell.key) || !(cell.p.start <= Date.now() && Date.now() < cell.p.stop)) return;
            startingRecordings.set(cell.key, { label: t('Record now'), since: Date.now() });
            immediate.disabled = true;
            try {
              recordings = await window.easyTV.recordNow(cell.row.id, cell.p.start);
            } catch (error) {
              console.error('Immediate recording failed:', error);
              window.alert(`${t('Recording failed: check FFmpeg and destination folder')}\n${error.message}`);
            } finally {
              startingRecordings.delete(cell.key);
              if (dialog.open && !recordingPanel) render();
              else if (dialog.open && recordingPanel) showRecordings();
            }
          });
          immediate.disabled = !live || startingRecordings.has(cell.key);
          immediate.dataset.liveStart = cell.p.start;
          immediate.dataset.liveStop = cell.p.stop;
          programmeActions.append(immediate);
        }
        programmeActions.append(recordButton);
      }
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
    const initial = restoreGuideProgramme(cells, selected, Date.now());
    if (initial && !recordingPanel) choose(initial);
    dialog.onkeydown = e => {
      if (e.target.closest('.recording-repeat') || recordingPanel || !e.target.closest('.guide-programme')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        window.navigateMediaView('home');
        return;
      }
      if (e.target.tagName === 'SELECT' && e.key.startsWith('Arrow'))
        return;
      if (e.key === 'Home' || (!e.ctrlKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 't')) {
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
        if (c) {
          choose(c);
          (details.querySelector('button:not(:disabled)') || dialog.querySelector('.guide-view-actions button:not(:disabled)'))?.focus();
        }
        return;
      }
      if (!e.key.startsWith('Arrow'))
        return;
      const c = cells.find(x => x.key === selected);
      if (!c)
        return;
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
      if (target) {
        e.preventDefault();
        choose(target, true);
      }
    };
    viewport.scrollLeft = jump ? (day === midnight(Date.now()) ? Math.max(0, (Date.now() - day) * scale - viewport.clientWidth / 2) : 0) : scroll[0];
    viewport.scrollTop = jump ? 0 : scroll[1];
    if (initial && !recordingPanel && (jump || restoreFocus)) choose(initial, true);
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
      let result = null;
      form.addEventListener('close', () => { form.remove(); resolve(result); }, { once: true });
      actions.append(button(t('Cancel'), () => form.close()));
      const submit = button(t('Schedule recording'), async () => {
        if (submit.disabled) return;
        showStarting(submit, t('Schedule recording'));
        actions.firstElementChild.disabled = true;
        try {
          result = await window.easyTV.addRecording(cell.row.id, cell.p.start,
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

  function sectionHeading(key, symbol) {
    const heading = make('h3', 'recording-section');
    const icon = make('span', 'recording-heading-icon', symbol);
    icon.setAttribute('aria-hidden', 'true');
    heading.append(icon, document.createTextNode(t(key)));
    return heading;
  }

  let diskUsage = null;
  let diskFolder = null;
  let diskUpdatedAt = 0;
  let diskPending = false;

  function renderDiskUsage() {
    const node = dialog.querySelector('.recording-disk-usage');
    if (!node) return;
    node.replaceChildren();
    node.append(make('div', 'recording-disk-title', t('Disk space')));
    if (!diskUsage) {
      node.append(make('div', '', t('Disk usage unavailable')));
      return;
    }
    const { total, recordings: used, available, other } = diskUsage;
    const format = bytes => `${new Intl.NumberFormat(lang(), { maximumFractionDigits: 1 }).format(bytes / 1073741824)} GiB`;
    const label = `${t('Recordings')}: ${format(used)} · ${t('Available space')}: ${format(available)} · ${t('Other disk usage')}: ${format(other)} · ${t('Total disk space')}: ${format(total)}`;
    const bar = make('div', 'recording-disk-bar');
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', label);
    bar.title = label;
    const legend = make('div', 'recording-disk-legend');
    for (const [kind, size, name] of [['recordings', used, t('Recordings')], ['available', available, t('Available space')], ['other', other, t('Other disk usage')]]) {
      const part = make('span', `disk-${kind}`);
      part.style.width = `${100 * size / total}%`;
      part.title = `${name}: ${format(size)}`;
      bar.append(part);
      const item = make('span', 'recording-disk-legend-item');
      item.append(make('i', `disk-${kind}`), make('span', '', `${name}: ${format(size)}`));
      legend.append(item);
    }
    node.append(bar, legend);
    node.title = label;
  }

  async function refreshDiskUsage() {
    if (!dialog.open || !recordingPanel || diskPending) return;
    if (diskFolder !== recordings.folder) {
      diskUsage = null;
      diskUpdatedAt = 0;
      diskFolder = recordings.folder;
    }
    if (Date.now() - diskUpdatedAt < 10000) return;
    diskPending = true;
    const folder = diskFolder;
    try {
      const result = await window.easyTV.recordingDiskUsage();
      if (folder === recordings.folder) {
        diskUsage = result;
        diskUpdatedAt = Date.now();
        renderDiskUsage();
      }
    } catch (error) { console.warn('Recording disk usage:', error); }
    finally { diskPending = false; }
  }

  function focusDefaultRecording() {
    (dialog.querySelector('[data-recording-play]') || dialog.querySelector('.recording-group button:not(:disabled)'))?.focus();
  }

  function showRecordings() {
    recordingPanel = true;
    const panel = dialog.querySelector('.guide-details');
    panel.classList.add('recordings-panel');
    panel.replaceChildren();
    renderDeleteToasts(panel);
    const nav = dialog.querySelector(".view-navigation");
    if (nav) renderViewNavigation(nav, "recordings");
    dialog.querySelector(".media-page-title").textContent = t("Recordings");
    const guideActions = dialog.querySelector('.guide-view-actions');
    if (guideActions) guideActions.hidden = true;
    const recurringSection = make('section', 'recording-group');
    panel.append(recurringSection);
    recurringSection.append(sectionHeading('Recurring rules', '◷'));
    if (!recordings.rules?.length) {
      recurringSection.append(make('p', '', t('No recurring rules. Choose a future programme and select all future broadcasts or a date range.')));
    }

    for (const rule of recordings.rules || []) {
      const line = make('div', 'guide-reservation');
      line.append(make('span', '', `${ruleDate(rule.from)} – ${rule.until ? ruleDate(rule.until) : t('All future broadcasts')} · ${rule.name} · ${rule.title}`));
      line.append(button(t('Delete recurring rule'), async () => {
        recordings = await window.easyTV.removeRecordingRule(rule.id);
        showRecordings();
      }));
      recurringSection.append(line);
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
      stopped: t('Stopped'), interrupted: t('Interrupted')
    };
    const groups = [
      ['Pending recordings', recordings.entries.filter(e => ['pending', 'recording'].includes(e.status))],
      ['Past recordings', recordings.entries.filter(e => !['pending', 'recording'].includes(e.status))]
    ];

    for (const [heading, entries] of groups) {
      const section = make('section', 'recording-group');
      panel.append(section);
      const headingRow = make('div', 'recording-group-header');
      headingRow.append(sectionHeading(heading, heading === 'Past recordings' ? '▶' : '⏺'));
      if (heading === 'Past recordings') {
        const folder = button(t('Open recording folder'), async () => {
          const error = await window.easyTV.openRecordingFolder();
          if (error) section.append(make('p', '', error));
        });
        folder.classList.add('recording-folder-inline');
        headingRow.append(folder, make('div', 'recording-disk-usage'));
      }
      section.append(headingRow);
      if (heading === 'Past recordings' && entries.length) {
        const controls = make('div', 'recording-actions bulk-recording-actions');
        const bulk = async selected => {
          if (!selected.length || !window.confirm(`${t('Delete recordings?')} (${selected.length})`)) return;
          recordings = await window.easyTV.bulkDeleteRecordings(selected.map(e => e.id));
          showRecordings();
        };
        controls.append(button(t('Delete unsuccessful and watched'), () => bulk(entries.filter(e => ['failed','missed','cancelled'].includes(e.status) || e.viewed >= 99))));
        controls.append(button(t('Delete by date'), () => {
          const form = make('dialog', 'recording-extra-dialog');
          const from = make('input'), to = make('input');
          from.type = to.type = 'date';
          const dates = make('div', 'recording-date-fields');
          for (const [label, input] of [[t('From'), from], [t('To'), to]]) {
            const field = make('label', '', label);
            field.append(input);
            dates.append(field);
          }
          const actions = make('div', 'recording-dialog-actions');
          form.append(make('h3', '', t('Delete by date')), dates, actions);
          actions.append(button(t('Delete'), () => {
            if (!from.value || !to.value || from.value > to.value) return;
            const begin = new Date(from.value + 'T00:00:00').getTime();
            const end = new Date(to.value + 'T00:00:00'); end.setDate(end.getDate()+1);
            form.close(); void bulk(entries.filter(e => (e.recordStart ?? e.start) >= begin && (e.recordStart ?? e.start) < +end));
          }), button(t('Close'), () => form.close()));
          form.addEventListener('close', () => form.remove()); document.body.append(form); form.showModal();
        }));
        controls.append(button(t('Delete all recordings'), () => bulk(entries)));
        section.append(controls);
      }
      if (!entries.length) section.append(make('p', '', t('No recordings')));
      for (const entry of [...entries].sort((a,b) => (a.recordStart ?? a.start) - (b.recordStart ?? b.start))) {
        const line = make('div', 'guide-reservation');
        line.dataset.recordingId = entry.id;
        const past = heading === 'Past recordings';
        const showDetails = () => {
          const details = JSON.stringify({ ...entry, file: entry.file ? entry.file.split(/[\\/]/).pop() : null, segments: entry.segments?.map(segment => ({ ...segment, file: segment.file.split(/[\\/]/).pop() })), unusableSegments: entry.unusableSegments?.map(file => file.split(/[\\/]/).pop()) }, null, 2);
          const info = make('dialog', 'recording-extra-dialog');
          const counts = new Map();
          for (const attempt of entry.attempts || []) {
            if (!attempt.stderr) continue;
            const message = attempt.stderr.replace(/0x[0-9a-f]+/gi, '0x…');
            counts.set(message, (counts.get(message) || 0) + 1);
          }
          const pre = make('pre', 'recording-diagnostic', JSON.stringify({
            ...JSON.parse(details), attempts: undefined,
            attemptCount: entry.attempts?.length || 0,
            errors: [...counts].map(([message, count]) => ({ count, message }))
          }, null, 2));
          info.append(make('h3', '', t('Recording details')));
          info.append(make('p', '', `${t('Programme')}: ${entry.title}`));
          const durationText = seconds => Number.isFinite(seconds) ? new Date(Math.round(seconds) * 1000).toISOString().slice(11, 19) : '—';
          const summary = make('dl', 'recording-summary');
          for (const [label, value] of [
            [t('Expected duration'), durationText(entry.expectedDuration ?? ((entry.recordStop ?? entry.stop) - (entry.recordStart ?? entry.start)) / 1000)],
            [t('Process duration'), durationText(entry.finishedAt && entry.startedAt ? (entry.finishedAt - entry.startedAt) / 1000 : NaN)],
            [t('Recorded duration'), durationText(entry.mediaDuration)],
            [t('Missing duration'), durationText(entry.missingDuration)],
            [t('Detected stalls'), entry.attempts ? String(entry.attempts.reduce((n, a) => n + (a.stalls?.length || 0), 0)) : '—']
          ]) summary.append(make('dt', '', label), make('dd', '', value));
          info.append(summary);
          if (entry.error) info.append(make('p', '', t(entry.error)));
          const actions = make('div', 'recording-dialog-actions');
          if (developerDiagnostics) {
            const copy = button(t('Copy diagnostics'), async () => {
              try {
                await navigator.clipboard.writeText(details);
                copy.textContent = '✓ ' + t('Copy diagnostics');
              } catch (error) {
                console.error('Copy diagnostics:', error);
                copy.textContent = '⚠ ' + t('Copy diagnostics');
              }
            });
            actions.append(copy);
          }
          actions.append(button(t('Close'), () => info.close()));
          if (developerDiagnostics) info.append(pre);
          else {
            const accordion = make('details', 'recording-diagnostic-accordion');
            accordion.append(make('summary', '', t('Diagnostics')), pre);
            info.append(accordion);
          }
          info.append(actions);
          info.addEventListener('keydown', e => e.stopPropagation());
          info.addEventListener('close', () => info.remove());
          document.body.append(info); info.showModal();
        };
        line.classList.add('compact-recording');
        const status = make('div', 'recording-status-column');
        const badge = button(shortLabels[entry.status] || labels[entry.status] || entry.status, showDetails);
        badge.classList.add('recording-status');
        badge.dataset.status = entry.status;
        badge.title = t('Recording details');
        status.append(badge);
        let viewed = null;
        if (past) {
          const percent = Math.max(0, Math.min(100, Number(entry.viewed) || 0));
          viewed = make('div', 'viewed-progress');
          viewed.dataset.watched = String(percent >= 99);
          viewed.title = percent ? t('Viewed {percent}%', { percent }) : t('Recording not yet viewed');
          viewed.setAttribute('role', 'progressbar');
          viewed.setAttribute('aria-label', viewed.title);
          viewed.setAttribute('aria-valuenow', String(percent));
          const fill = make('span', 'viewed-fill');
          fill.style.width = `${percent}%`;
          viewed.append(fill);
          status.append(viewed);
        }
        line.append(status);
        const description = `${recordingRange(entry.recordStart ?? entry.start, entry.recordStop ?? entry.stop, lang())} · ${entry.name} · ${entry.title}`;
        const desc = make('div', 'recording-description');
        const title = make('div', 'recording-title', `${entry.name} · ${entry.title}`);
        const timingNode = make('div', 'recording-timing', recordingRange(entry.start, entry.stop, lang()));
        const durationNode = make('div', 'recording-duration');
        const bar = make('div', 'capture-progress');
        const fill = make('span', 'capture-fill');
        bar.append(fill);
        const updateDuration = () => {
          const model = window.recordingDurationModel(entry, Date.now());
          durationNode.textContent = model.text;
          bar.hidden = model.percent === null;
          fill.style.width = `${model.percent ?? 0}%`;
          bar.title = t('Recorded duration');
        };
        const progressRow = make('div', 'recording-progress-row');
        status.insertBefore(progressRow, status.children[1] || null);
        progressRow.append(bar, durationNode);
        updateDuration();
        // Past recordings without a capture meter show viewing progress beside duration.
        if (bar.hidden && viewed) progressRow.insertBefore(viewed, durationNode);
        if (entry.status === 'recording') durationNode.updateDuration = updateDuration;
        desc.append(title, timingNode);
        desc.title = description;
        line.append(desc);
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
          play.replaceChildren(play.querySelector('.button-prefix') || document.createTextNode('▶'));
          play.setAttribute("aria-label", t("Play recording"));
          if (entry.playable) {
            play.dataset.recordingPlay = 'true';
            rowActions.append(play);
          }
        }
        {
          const remove = button(t('Delete'), async () => {
            try {
              recordings = await window.easyTV.deleteRecording(entry.id);
              showRecordings();
            } catch {
              panel.append(make('p', '', t('Unable to delete recording')));
            }
          });
          remove.replaceChildren(remove.querySelector('.button-prefix') || document.createTextNode('×'));
          remove.setAttribute('aria-label', t('Delete'));
          rowActions.append(remove);
        }
        section.append(line);
      }
    }
    if (diskFolder !== recordings.folder) diskUsage = null;
    renderDiskUsage();
    void refreshDiskUsage();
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
      const progress = createToastCountdown(7000, job.deadline - Date.now());
      const close = button('×', async () => {
        close.disabled = undo.disabled = true;
        recordings = await window.easyTV.commitRecordingDelete(job.id);
        if (dialog.open && recordingPanel) showRecordings();
      });
      close.title = t('Delete now');
      close.setAttribute('aria-label', close.title);
      toast.append(undo, progress, close);
      stack.append(toast);
    }
    panel.append(stack);
  }

  setInterval(async () => {
    for (const node of dialog.querySelectorAll('[data-live-start]')) {
      if (!startingRecordings.has(selected)) node.disabled = !(Number(node.dataset.liveStart) <= Date.now() && Date.now() < Number(node.dataset.liveStop));
    }
    for (const node of dialog.querySelectorAll('.recording-duration')) node.updateDuration?.();
    void refreshDiskUsage();
    if (!dialog.open || !dialog.querySelector('.guide-details') || document.querySelector('.recording-repeat[open], .recording-extra-dialog[open]')) return;
    try {
      const token = generation;
      const next = await window.easyTV.listRecordings();
      if (token !== generation || !dialog.open) return;
      if (JSON.stringify(next) !== JSON.stringify(recordings)) {
        recordings = next;
        if (dialog.open && recordingPanel) {
          const focus = captureRemoteFocus(dialog);
          showRecordings();
          restoreRemoteFocus(dialog, focus);
        } else if (dialog.open && data) {
          const focus = captureRemoteFocus(dialog);
          render();
          restoreRemoteFocus(dialog, focus);
        }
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
    return; close(false); window.easyTV.openChannel(row.id); }

  function close(returnToPlayback = true) { dialog.querySelector('.recording-repeat[open]')?.close(); recordingPanel = false; generation++; clearInterval(timer); if (dialog.open)
    dialog.close(); window.easyTV.setGuideOpen(false, returnToPlayback); focusHomeSelection(); }

  async function refresh(first = false) { if (document.querySelector('.recording-repeat[open], .recording-extra-dialog[open]')) return; const token = ++generation; try {
    const [result, bookings, stations] = await Promise.all([
      window.easyTV.getEPGGuide(),
      window.easyTV.listScheduledViewing(),
      window.easyTV.getChannels()
    ]);
    if (token !== generation || !dialog.open) return;
    const recordList = await window.easyTV.listRecordings();
    if (token !== generation || !dialog.open) return;
    recordings = recordList;
    recordingChannels = new Set(stations.filter(c => c.directUrl && !c.service).map(c => c.id));
    if (token !== generation || !dialog.open)
      return;
    data = result;
    if (!days().includes(day)) { day = midnight(Date.now()); selected = null; }
    reservations = bookings;
    const restoreRecordings = recordingPanel;
    const focus = first ? null : captureRemoteFocus(dialog);
    render(first);
    if (restoreRecordings) showRecordings();
    restoreRemoteFocus(dialog, focus);
    if (first && restoreRecordings) focusDefaultRecording();
  }
  catch (e) {
    if (token === generation && dialog.open)
      renderLoading(t('Error: {message}', { message: e.message }));
  } }

  function renderLoading(label) {
    const nav = make('nav', 'view-navigation');
    renderViewNavigation(nav, recordingPanel ? 'recordings' : 'guide');
    const header = make('div', 'guide-header media-header');
    const brand = document.getElementById('media-brand').cloneNode(true);
    brand.removeAttribute('id');
    brand.querySelector('#app-version').removeAttribute('id');
    const actions = make('div', 'header-actions');
    actions.append(nav, make('span', 'current-clock'), makeNetworkButton(), makeCloseViewButton());
    header.append(brand, actions);
    dialog.replaceChildren(header, make('p', '', label));
    updateClocks();
  }

  window.navigateMediaView = view => {
    if (!saved || saving) return;
    if (editing && view !== 'settings') {
      if (!back.hidden && !window.confirm(t('Discard unsaved settings?'))) return;
      closeSettings();
    }
    if (view === 'home' || view === 'settings') {
      if (dialog.open) close(false);
      if (view === 'settings' && !editing) openSettings();
      else if (view === 'home') focusHomeSelection();
      return;
    }
    recordingPanel = view === 'recordings';
    if (dialog.open && data && dialog.querySelector('.guide-details')) {
      const showList = recordingPanel;
      render(!showList);
      if (showList) { showRecordings(); focusDefaultRecording(); }
      void refresh();
      return;
    }
    if (!dialog.open) {
      day ??= midnight(Date.now());
      renderLoading(t('Programme guide'));
      dialog.showModal();
      window.easyTV.setGuideOpen(true);
      timer = setInterval(() => void refresh(), 60000);
    } else renderLoading(t('Programme guide'));
    void refresh(true);
  };

  function toggle() {
    if (dialog.open && !recordingPanel) window.navigateMediaView('home');
    else window.navigateMediaView('guide');
  }
  dialog.addEventListener('keydown', e => {
    if (e.defaultPrevented) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      window.navigateMediaView('home');
    } else if (!e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && !e.target.closest('input,textarea,select') && e.key.toLowerCase() === 'h') {
      e.preventDefault(); window.navigateMediaView('home');
    } else if (!recordingPanel && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && !e.target.closest('input,textarea,select') && ['t', 'f'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      if (e.key.toLowerCase() === 't') { day = midnight(Date.now()); selected = null; render(true); }
      else { filter = !filter; selected = null; render(); }
    } else if (e.key.startsWith('Arrow')) {
      navigateRemoteFocus(e, dialog);
    }
  });
  dialog.addEventListener('cancel', e => { e.preventDefault(); window.navigateMediaView('home'); });
  document.getElementById('guide-button').onclick = toggle;
  window.easyTV.onGuideShortcut(toggle);
})();
