// Checks the viewer page: node tests/test_site.mjs
// - no font files in git (SimpleBits' licence forbids redistribution; they're served from the tile bucket),
// - every theme block sets every registered token, so each fade has a start and an end,
// - the page's LAYOUT matches the published v1 tiles.json, and every place is on the map.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const root = new URL("..", import.meta.url);
const html = readFileSync(new URL("site/index.html", root), "utf8");

// 1. Fonts never committed.
const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n");
const fonts = tracked.filter((f) => /\.(woff2?|otf|ttf)$/i.test(f));
assert.deepEqual(fonts, [], `font files tracked in git: ${fonts.join(", ")}`);
assert.ok(!/url\((["']?)(?!https:\/\/tiles\.tinybend\.city\/fonts\/)[^)]*\.woff2/.test(html), "a font is loaded from somewhere other than the tile bucket");

// 2. Four themes, each setting every @property token.
const tokens = [...html.matchAll(/@property (--[\w-]+)/g)].map((m) => m[1]);
assert.ok(tokens.length >= 25, `only ${tokens.length} registered tokens`);
const selectors = [
  ":root {\n    --paper",
  ':root[data-theme="dark"] {',
  ':root[data-season="winter"] {',
  ':root[data-season="winter"][data-theme="dark"] {',
];
for (const sel of selectors) {
  const at = html.indexOf(sel);
  assert.ok(at >= 0, `missing theme block ${sel}`);
  const block = html.slice(at, html.indexOf("}", at));
  const missing = tokens.filter((t) => !new RegExp(`${t}\\s*:`).test(block));
  assert.deepEqual(missing, [], `${sel.split(" {")[0]} doesn't set ${missing.join(", ")}`);
}
// Every registered token is in the fade.
const fade = html.match(/transition-property:([^;]+);/)[1];
for (const t of tokens) assert.ok(fade.includes(t), `${t} is not transitioned`);

// 3. LAYOUT is the published summer v1 tiles.json (https://tiles.tinybend.city/v1/tiles.json, read 2026-12-01).
const V1 = { tile: 512, maxZoom: 9, format: "webp", x: -112229, y: -21792, width: 147456, height: 81920 };
const layout = Function(`return (${html.match(/const LAYOUT = (\{[^}]+\});/)[1]})`)();
assert.deepEqual(layout, V1);
const places = [...html.matchAll(/\{ name: "([^"]+)",[^}]*?x: (-?\d+), y: (-?\d+)/g)];
assert.ok(places.length >= 10, `only ${places.length} places parsed`);
for (const [, name, x, y] of places) {
  assert.ok(+x > V1.x && +x < V1.x + V1.width && +y > V1.y && +y < V1.y + V1.height, `${name} is off the map`);
}

console.log(`site ok: ${tokens.length} tokens in 4 themes, ${places.length} places, no fonts in git`);
