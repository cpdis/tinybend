// The What's new list in the About box (site/whatsnew.json): short plain lines, dated, newest
// first, each with a link that lands on the map. Adapted from Tiny Perth's test of the same name.
//
//   node tests/test_whatsnew.mjs
import { readFileSync } from "node:fs";

const assert = (c, m) => { if (!c) throw new Error(m); };
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const html = read("site/index.html");

// The map's box, from the page itself.
const LAYOUT = new Function(`${/const LAYOUT = \{[^}]*\};/.exec(html)[0]} return LAYOUT;`)();
// Nothing on first load: the page fetches the list only when About opens.
assert(!/href=["'][^"']*whatsnew\.json/.test(html), "index.html doesn't preload whatsnew.json");
assert(/\$\("about"\)\.addEventListener\("click", \(\) => \{\s*if \(newsAsked\)/.test(html), "the list is fetched from About's click");

// The query parameters the page reads, and the values each takes.
const PARAMS = {
  season: (v) => ["summer", "winter", "live"].includes(v),
  trails: (v) => v === "on",
  ale: (v) => v === "on",
  date: (v) => /^\d{4}-\d{2}-\d{2}$/.test(v),
  at: (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v),
};

const entries = JSON.parse(read("site/whatsnew.json"));
assert(Array.isArray(entries) && entries.length >= 1, "a list of entries");
const today = new Date(Date.now() - 8 * 3600e3 + 24 * 3600e3).toISOString().slice(0, 10); // Bend's date, with a day's slack.
const texts = new Set();
let newest = "9999-12-31";
for (const e of entries) {
  const name = JSON.stringify(e.text ?? e).slice(0, 60);
  assert(JSON.stringify(Object.keys(e).sort()) === '["date","link","text"]', `${name}: date, text and link only`);

  assert(/^\d{4}-\d{2}-\d{2}$/.test(e.date) && new Date(`${e.date}T00:00Z`).toISOString().startsWith(e.date), `${name}: ${e.date} is a real date`);
  assert(e.date >= "2026-11-27" && e.date <= today, `${name}: ${e.date} is between the project's start and today`);
  assert(e.date <= newest, `${name}: ${e.date} comes after ${newest}, but the list is newest first`);
  newest = e.date;

  assert(typeof e.text === "string" && e.text === e.text.trim() && e.text.length >= 10 && e.text.length <= 120, `${name}: one line of 10 to 120 characters (${e.text.length})`);
  assert(!/[<>&]|\s{2}/.test(e.text), `${name}: plain text, no markup`);
  assert(/[.!?]$/.test(e.text), `${name}: ends like a sentence`);
  assert(!/tiny\s*\.?\s*london|tiny\s*val[eè]ncia|tiny\s*perth/i.test(e.text), `${name}: names other maps`);
  assert(!texts.has(e.text), `${name}: said twice`);
  texts.add(e.text);

  // The link: what follows the address, a #x,y,zoom view on the map, and only parameters the page reads.
  assert(typeof e.link === "string" && /^[?#]/.test(e.link), `${name}: the link starts ? or #`);
  const url = new URL(e.link, "https://www.tinybend.city/");
  const hash = url.hash.slice(1).split(",");
  assert(hash.length === 3 && /^\d+\.\d{2}$/.test(hash[2]), `${name}: the view is x,y,zoom with the zoom to two places, as the page writes it`);
  const [x, y, zoom] = hash.map(Number);
  assert(Number.isInteger(x) && Number.isInteger(y), `${name}: x and y are whole map pixels`);
  // On the map or the chart around it, which runs half the map's size past it on every side (site/edge/edge.js).
  const px = LAYOUT.width / 2, py = LAYOUT.height / 2;
  assert(x >= LAYOUT.x - px && y >= LAYOUT.y - py && x < LAYOUT.x + LAYOUT.width + px && y < LAYOUT.y + LAYOUT.height + py, `${name}: ${x},${y} is on the map or its chart`);
  assert(zoom >= 1 && zoom <= 360, `${name}: zoom ${zoom} is one a laptop can show`);
  for (const [k, v] of url.searchParams) assert(PARAMS[k]?.(v), `${name}: ?${k}=${v} isn't one the page reads`);
}
console.log("whatsnew ok", entries.length, "entries,", entries.at(-1).date, "to", entries[0].date);
