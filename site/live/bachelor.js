// Mt. Bachelor today: which lifts and runs are open, from /api/bachelor (site/api/bachelor.js),
// matched to OpenStreetMap's names for the life layer's chairs and skiers and the trail map.
//
// The two sources spell things differently ("Pine Marten Express" and "Pine Marten", "Rooster
// Tail" and "Roostertail", "Cliffhanger" and "Cliffhanger (upper)"), so names are compared
// folded: lower case, no brackets, no "express", "chair", "lift" or "carpet", no spaces or
// punctuation, and failing that within two letters. A run is open when any of its parts is.
//
// Nordic, snowshoe, hiking and uphill trails are matched apart from the runs ("Early Riser" is a
// lift and a Nordic loop), as paths.
//
// ?bachelor=open shows every lift running and every run open, whatever the report says.

const params = new URLSearchParams(globalThis.location?.search ?? "");
export const FORCE_OPEN = params.get("bachelor") === "open";

/** A name folded for matching. */
export function fold(name) {
  return String(name ?? "").toLowerCase().replace(/\([^)]*\)/g, " ").replace(/\b(express|chair|chairlift|lift|carpet|quad|triple)\b/g, " ").replace(/[^a-z0-9]/g, "");
}

function distance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

const OPEN = new Set(["open", "opening", "partial", "partially_open"]);

/**
 * The report read for one season: { season, open, total, runsOpen, runsTotal, pathsOpen,
 * pathsTotal, lift(name), run(name), path(name) }, where open and total count lifts, and lift,
 * run and path answer "open", "closed" or null when the report has no such name.
 */
export function readReport(report, season) {
  const pick = (rows, nameAt = 0, statusAt = 1, seasonAt) => {
    const map = new Map();
    for (const row of rows ?? []) {
      if (row[seasonAt] && row[seasonAt] !== season) continue;
      const key = fold(row[nameAt]);
      if (!key) continue;
      const open = OPEN.has(String(row[statusAt]).toLowerCase());
      map.set(key, (map.get(key) ?? false) || open);
    }
    return map;
  };
  const lifts = pick(report?.lifts, 0, 1, 2);
  const PATH = /cross_country|snowshoe|hiking|uphill/;
  const runs = pick((report?.trails ?? []).filter((t) => !PATH.test(t[2] ?? "")), 0, 1, 3);
  const paths = pick((report?.trails ?? []).filter((t) => PATH.test(t[2] ?? "")), 0, 1, 3);
  const look = (map) => {
    const cache = new Map();
    return (name) => {
      const key = fold(name);
      if (!key) return null;
      if (cache.has(key)) return cache.get(key);
      let hit = map.has(key) ? map.get(key) : undefined;
      if (hit === undefined && key.length >= 6) {
        const near = [...map.keys()].filter((k) => distance(k, key) <= 2 || (k.length >= 6 && (k.startsWith(key) || key.startsWith(k))));
        if (near.length) hit = near.some((k) => map.get(k));
      }
      const answer = hit === undefined ? null : FORCE_OPEN || hit ? "open" : "closed";
      cache.set(key, answer);
      return answer;
    };
  };
  const count = (map) => (FORCE_OPEN ? map.size : [...map.values()].filter(Boolean).length);
  return {
    season, open: count(lifts), total: lifts.size, runsOpen: count(runs), runsTotal: runs.size, pathsOpen: count(paths), pathsTotal: paths.size,
    lift: look(lifts), run: look(runs), path: look(paths),
  };
}

let current = null, fetched = 0;
const listeners = new Set();

async function refresh() {
  try {
    const reply = await fetch("/api/bachelor", { headers: { accept: "application/json" } });
    if (!reply.ok) return;
    const report = await reply.json();
    if (!Array.isArray(report?.lifts)) return;
    current = report;
    fetched = Date.now();
    for (const fn of listeners) fn(current);
  } catch {}
}

/** Calls fn(report) now (if a report is in) and every time a new one arrives. Checks every 5 minutes. */
export function onReport(fn) {
  listeners.add(fn);
  if (current) fn(current);
  if (listeners.size === 1) {
    refresh();
    setInterval(() => { if (document.visibilityState === "visible" || Date.now() - fetched > 15 * 60e3) refresh(); }, 5 * 60e3);
  }
  return () => listeners.delete(fn);
}
