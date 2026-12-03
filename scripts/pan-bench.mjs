// Pans the map in a phone-sized window (402 x 874 CSS px at 3x, an iPhone 17) and reports how
// often frames came: frames a second and the gaps between them. The page is served from a folder
// on disk, so two checkouts can be compared; /api/* is passed on to the live site and /fx/* serves
// the weather fixtures in tests/fixtures/weather.
//
//   node scripts/pan-bench.mjs [--engine chromium|webkit] [--headed] [--throttle 4] [--runs 3]
//                              [--site site] [--port 8090] [scenario ...]
//
// Chromium drags with real touch events and can slow its CPU (--throttle 4 is roughly a phone).
// WebKit (Safari's engine) drags with the mouse and has no throttle; run it --headed on a Mac so
// the page is drawn on the GPU, as on a phone. Needs Playwright (npx playwright, or global).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); if (i < 0) return fallback; const v = args[i + 1]; args.splice(i, 2); return v; };
const flag = (name) => { const i = args.indexOf(`--${name}`); if (i < 0) return false; args.splice(i, 1); return true; };
const engine = opt("engine", "chromium"), throttle = +opt("throttle", "1"), runs = +opt("runs", "3");
const site = path.resolve(opt("site", path.join(here, "../site"))), port = +opt("port", "8090"), headed = flag("headed");
const fixtures = path.join(here, "../tests/fixtures/weather");

// Each starts on a view and look someone might pan around in.
const SCENES = {
  bachelor: "?theme=dark&trails=on&weather=/fx/bachelor-snowing.json&at=06:22#-86000,31000,7", // Live: snow, dusk, trails
  town: "?season=summer&theme=light&at=17:30#-700,1000,6", // Summer afternoon downtown: cars, people
  towndark: "?theme=dark&weather=/fx/bachelor-snowing.json&at=19:30#-700,1000,6", // Live at night: lamps, lights
  winter: "?season=winter&theme=light&trails=on&at=11:00#-86000,31000,7", // Winter on Bachelor: skiers, runs
};
const scenes = args.length ? args : ["bachelor", "town", "towndark"];

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml" };
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname.startsWith("/api/")) {
    try { const r = await fetch(`https://www.tinybend.city${u.pathname}${u.search}`); res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "application/json" }); res.end(Buffer.from(await r.arrayBuffer())); }
    catch { res.writeHead(502); res.end(); }
    return;
  }
  const file = u.pathname.startsWith("/fx/") ? path.join(fixtures, path.basename(u.pathname)) : path.join(site, decodeURIComponent(u.pathname).replace(/\/$/, "/index.html"));
  fs.readFile(file, (err, data) => { res.writeHead(err ? 404 : 200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" }); res.end(data); });
});
await new Promise((done) => server.listen(port, done));

let pw;
try { pw = await import("playwright"); } catch { pw = createRequire(path.join(process.execPath, "../../lib/node_modules/"))("playwright"); }
const browser = await pw[engine].launch({ headless: !headed });
const touch = engine === "chromium";
const results = [];
for (const scene of scenes) {
  const ctx = await browser.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, ...(touch ? { isMobile: true, hasTouch: true } : {}), colorScheme: "dark" });
  const page = await ctx.newPage();
  const cdp = touch ? await ctx.newCDPSession(page) : null;
  await page.goto(`http://localhost:${port}/${SCENES[scene]}`);
  await page.waitForFunction(() => window.tinybend?.viewer?.world.getItemCount() > 0, null, { timeout: 30000 });
  await page.waitForTimeout(10000); // Tiles, figures and trails load; the opening settles.
  if (cdp && throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
  for (let r = 0; r < runs; r++) {
    // Each run's loop stops itself once a later run starts, so runs never share a frame count.
    await page.evaluate(() => { const id = (window.__id = (window.__id ?? 0) + 1), f = (window.__f = []); const loop = (t) => { if (window.__id !== id) return; f.push(t); requestAnimationFrame(loop); }; requestAnimationFrame(loop); });
    // Four drags, like a thumb panning around.
    for (const [dx, dy] of [[-250, -300], [250, 300], [-300, 150], [300, -150]]) {
      if (cdp) await cdp.send("Input.synthesizeScrollGesture", { x: 200, y: 450, xDistance: dx, yDistance: dy, speed: 900, gestureSourceType: "touch" });
      else {
        await page.mouse.move(200, 450); await page.mouse.down();
        for (let i = 1; i <= 40; i++) { await page.mouse.move(200 + (dx * i) / 40, 450 + (dy * i) / 40); await page.waitForTimeout(8); }
        await page.mouse.up();
      }
    }
    await page.waitForTimeout(300);
    const f = await page.evaluate(() => { window.__id++; return window.__f; });
    const gaps = f.slice(1).map((t, i) => t - f[i]).sort((a, b) => a - b), span = f.at(-1) - f[0];
    const row = { scene, engine, throttle, fps: +((gaps.length / span) * 1000).toFixed(1), p50: +gaps[gaps.length >> 1].toFixed(1), p95: +gaps[Math.floor(gaps.length * 0.95)].toFixed(1), worst: +gaps.at(-1).toFixed(1), slow: gaps.filter((g) => g > 20).length, frames: gaps.length };
    results.push(row);
    console.log(JSON.stringify(row));
  }
  await ctx.close();
}
await browser.close();
server.close();
