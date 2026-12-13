'use strict';

// Keep the visual countdown independent of the actual expiry/undo deadline.
function toastCountdownState(duration, remaining = duration) {
  const total = Number.isFinite(duration) ? Math.max(0, duration) : 0;
  const time = Number.isFinite(remaining) ? Math.max(0, Math.min(total, remaining)) : 0;
  return { remaining: time, offset: total ? 100 * (1 - time / total) : 100 };
}

function createToastCountdown(duration, remaining = duration) {
  const state = toastCountdownState(duration, remaining);
  const ns = 'http://www.w3.org/2000/svg';
  const ring = document.createElementNS(ns, 'svg');
  ring.setAttribute('class', 'toast-countdown');
  ring.setAttribute('viewBox', '0 0 24 24');
  ring.setAttribute('aria-hidden', 'true');
  ring.setAttribute('focusable', 'false');

  function circle(className) {
    const node = document.createElementNS(ns, 'circle');
    node.setAttribute('class', className);
    node.setAttribute('cx', '12');
    node.setAttribute('cy', '12');
    node.setAttribute('r', '9');
    node.setAttribute('pathLength', '100');
    return node;
  }

  const track = circle('toast-countdown-track');
  const fill = circle('toast-countdown-fill');
  fill.setAttribute('transform', 'rotate(-90 12 12)');
  fill.setAttribute('stroke-dasharray', '100 100');
  fill.setAttribute('stroke-dashoffset', String(state.offset));
  ring.append(track, fill);

  if (state.remaining > 0) {
    fill.animate([
      { strokeDashoffset: String(state.offset) },
      { strokeDashoffset: '100' }
    ], { duration: state.remaining, easing: 'linear', fill: 'forwards' });
  }
  return ring;
}

if (typeof module !== 'undefined') module.exports = { toastCountdownState, createToastCountdown };
