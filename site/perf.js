// ?perf shows a small meter for checking smoothness on a real phone: frames a second, the
// middle and the 95th-percentile gap between frames, and the slow frames (over 50 ms, the
// Long Animation Frames line) in the last five seconds. Pan around and read it off.
// It costs nothing without ?perf.
if (new URLSearchParams(location.search).has("perf")) {
  const box = document.createElement("div");
  box.id = "perf";
  Object.assign(box.style, {
    position: "fixed", right: "8px", top: "calc(env(safe-area-inset-top) + 8px)", zIndex: "1000", pointerEvents: "none",
    font: "600 11px/1.35 ui-monospace, Menlo, monospace", color: "#fff", background: "rgb(0 0 0 / 0.72)",
    padding: "6px 8px", borderRadius: "4px", whiteSpace: "pre",
  });
  document.body.appendChild(box);
  const frames = [];
  let last = 0, shown = 0;
  const loop = (t) => {
    requestAnimationFrame(loop);
    if (last) frames.push([t, t - last]);
    last = t;
    while (frames.length && t - frames[0][0] > 5000) frames.shift();
    if (t - shown < 500 || frames.length < 2) return;
    shown = t;
    const gaps = frames.map((f) => f[1]).sort((a, b) => a - b);
    const at = (q) => gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * q))].toFixed(0);
    const span = frames.at(-1)[0] - frames[0][0] + frames[0][1];
    box.textContent = `${((frames.length / span) * 1000).toFixed(0)} fps · ${devicePixelRatio}x\np50 ${at(0.5)} ms  p95 ${at(0.95)} ms\nslow ${gaps.filter((g) => g > 50).length}  worst ${gaps.at(-1).toFixed(0)} ms`;
  };
  requestAnimationFrame(loop);
}
