// Ignore jitter relative to the last visible pointer position.
function createPointerFilter(threshold = 12) {
  let anchor;
  return (event, hidden) => {
    if (event.type !== 'pointermove' && event.type !== 'mousemove') return true;
    const point = [event.screenX, event.screenY];
    if (!anchor || !hidden) {
      anchor = point;
      return !hidden;
    }
    if (Math.hypot(point[0] - anchor[0], point[1] - anchor[1]) < threshold) return false;
    anchor = point;
    return true;
  };
}
if (typeof module !== 'undefined') module.exports = { createPointerFilter };
