// Ported from Tiny Perth (cpdis/tinyperth site/life/poll.js) for Tiny Bend's cars, buses and planes, 2026-12-03.
// Polls a feed only while someone can use the answer. A tick each second checks three things:
// the layer wants data, the tab is visible, and no request is still out. When all hold and the
// last answer is older than `every` ms, it asks again. So a hidden tab, or a layer switched off,
// sends nothing, and switching the layer back on, or returning to the tab, refreshes within a second.
export function poll(refresh, every, wanted = () => true) {
  let at = -Infinity, busy = false;
  async function tick() {
    if (busy || document.hidden || !wanted() || performance.now() - at < every) return;
    busy = true;
    try { await refresh(); } finally { at = performance.now(); busy = false; }
  }
  tick();
  setInterval(tick, 1000);
}
