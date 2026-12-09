function recordingDurationModel(entry, now) {
  const total = entry.manualStop ? null : entry.expectedDuration ?? ((entry.recordStop ?? entry.stop) - (entry.recordStart ?? entry.start)) / 1000;
  const standard = seconds => Number.isFinite(seconds) ? `${Math.floor(Math.max(0, seconds) / 3600)}:${String(Math.floor(Math.max(0, seconds) / 60) % 60).padStart(2, '0')}` : '—';
  const adaptive = seconds => {
    const n = Math.floor(Math.max(0, seconds));
    if (n < 60) return `${n}"`;
    if (n < 3600) return `${Math.floor(n / 60)}' ${String(n % 60).padStart(2, '0')}"`;
    return `${Math.floor(n / 3600)}h ${String(Math.floor(n / 60) % 60).padStart(2, '0')}'`;
  };
  if (entry.status === 'pending') return { text: standard((entry.stop - entry.start) / 1000), percent: null };
  if (!['recording', 'partial'].includes(entry.status)) return { text: standard(entry.mediaDuration), percent: null };
  const seconds = entry.status === 'partial' ? entry.mediaDuration : (entry.attempts || []).reduce((sum, attempt) => sum + (attempt.duration ?? attempt.mediaSeconds ?? 0), 0);
  if (!Number.isFinite(seconds)) return { text: '—', percent: null };
  return { text: adaptive(seconds) + (total > 0 ? ` / ${standard(total)}` : ''), percent: total > 0 ? Math.min(100, Math.max(0, seconds / total * 100)) : null };
}
if (typeof module !== 'undefined') module.exports = { recordingDurationModel };
if (typeof window !== 'undefined') window.recordingDurationModel = recordingDurationModel;
