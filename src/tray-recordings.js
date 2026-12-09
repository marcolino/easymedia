'use strict';

const statusKeys = {
  recording: 'Recording in progress',
  pending: 'Pending recording',
  completed: 'Recording completed',
  partial: 'Partial recording',
  stopped: 'Recording stopped',
  interrupted: 'Interrupted',
  failed: 'Recording failed',
  missed: 'Recording missed',
  cancelled: 'Recording cancelled'
};

function summarize(entries, seen) {
  const completed = ['completed', 'partial', 'stopped', 'interrupted'];
  const failed = ['failed', 'missed'];
  const rows = entries.filter(e => statusKeys[e.status]).map(e => ({
    ...e,
    statusKey: statusKeys[e.status],
    fresh: [...completed, ...failed].includes(e.status) && !seen.has(e.id),
    httpStatus: /(?:HTTP(?: error)?[ :]+|returned[ :]+|server error[ :]+)([45]\d\d)\b/i.exec(e.error || '')?.[1]
  }));
  const rank = e => e.status === 'recording' ? 0 : e.status === 'pending' ? 1 : e.fresh ? 2 : 3;
  rows.sort((a, b) => rank(a) - rank(b) || b.start - a.start);
  const count = predicate => rows.filter(predicate).length;
  return {
    entries: rows,
    pending: count(e => e.status === 'pending'),
    active: count(e => e.status === 'recording'),
    completed: count(e => completed.includes(e.status)),
    failed: count(e => failed.includes(e.status)),
    fresh: count(e => e.fresh),
    newCompleted: count(e => e.fresh && completed.includes(e.status)),
    newFailed: count(e => e.fresh && failed.includes(e.status))
  };
}

// Keep native menu labels left-aligned, without artificial padding.
function formatCounts(items) {
  return items.map(({ icon, label, count }) => `${icon}  ${count} ${label}`);
}

module.exports = { summarize, formatCounts };
