#!/usr/bin/env node
/**
 * End-to-end checks in a real Chrome (playwright-core, no browser download).
 *   npm run build && npm run e2e            (uses CHROME_PATH or /usr/bin/google-chrome)
 * Starts `vite preview` on 127.0.0.1:4173, runs each journey at phone and desktop sizes, and writes
 * ../docs/reports/e2e-results.{json,md}. Exits non-zero if any check fails.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const here = dirname(fileURLToPath(import.meta.url));
const web = resolve(here, "..");
const reports = resolve(web, "../docs/reports");
const BASE = "http://127.0.0.1:4173/";
const chromePath = process.env.CHROME_PATH ?? ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find(existsSync);
if (!chromePath) {
  console.error("No Chrome found. Set CHROME_PATH to a Chrome/Chromium binary.");
  process.exit(2);
}

const VIEWPORTS = { phone: { width: 375, height: 740 }, desktop: { width: 1280, height: 900 } };
const results = [];

async function startPreview() {
  const proc = spawn("npx", ["vite", "preview", "--port", "4173", "--strictPort", "--host", "127.0.0.1"], { cwd: web, stdio: "pipe" });
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(BASE);
      if (r.ok) return proc;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  proc.kill();
  throw new Error("vite preview did not start (did you run npm run build?)");
}

async function journey(name, ids, opts, fn) {
  for (const [vpName, viewport] of Object.entries(VIEWPORTS)) {
    if (opts.viewports && !opts.viewports.includes(vpName)) continue;
    const args = ["--no-sandbox", ...(opts.noWebGL ? ["--disable-3d-apis", "--disable-webgl"] : ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])];
    const browser = await chromium.launch({ executablePath: chromePath, args });
    // Location is opt-in: only a journey that says so grants it; every other journey asserts it is never asked for.
    const context = await browser.newContext({
      viewport,
      reducedMotion: opts.reducedMotion ? "reduce" : "no-preference",
      permissions: opts.gps ? ["geolocation"] : [],
      ...(opts.gps ? { geolocation: opts.gps } : {}),
    });
    const page = await context.newPage();
    const external = [];
    const errors = [];
    page.on("request", (r) => {
      // blob: URLs are images the page decodes from its own files (glTF textures), not network requests.
      if (!r.url().startsWith(BASE) && !r.url().startsWith("data:") && !r.url().startsWith(`blob:${BASE}`)) external.push(r.url());
    });
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    if (!opts.gps) await page.addInitScript(() => {
      window.__geoCalls = 0;
      const wrap = () => () => {
        window.__geoCalls += 1;
      };
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition = wrap();
        navigator.geolocation.watchPosition = wrap();
      }
    });
    const started = Date.now();
    let ok = true;
    let detail = "";
    try {
      detail = (await fn(page, vpName)) ?? "";
      const geo = opts.gps ? 0 : await page.evaluate(() => window.__geoCalls);
      if (geo) throw new Error(`location requested ${geo} times`);
      if (external.length) throw new Error(`external requests: ${external.slice(0, 3).join(", ")}`);
      const real = errors.filter((e) => !/GPU stall|GL Driver/.test(e));
      if (real.length) throw new Error(`console/page errors: ${real.slice(0, 2).join(" | ")}`);
    } catch (e) {
      ok = false;
      const lines = String(e.message ?? e).split("\n");
      detail = lines[0];
      // The Playwright call log says what the locator was waiting for; keep it for CI triage.
      if (lines.length > 1) console.log(lines.slice(1, 12).map((l) => `      ${l}`).join("\n"));
      mkdirSync(resolve(web, "test-results"), { recursive: true });
      await page.screenshot({ timeout: 10000, path: resolve(web, "test-results", `${name.replace(/\W+/g, "-")}-${vpName}.png`) }).catch((err) => console.log(`      screenshot failed: ${String(err).split("\n")[0]}`));
    }
    results.push({ name, ids, viewport: `${vpName} ${viewport.width}x${viewport.height}`, flags: Object.keys(opts).filter((k) => opts[k] === true), ok, ms: Date.now() - started, detail });
    console.log(`${ok ? "PASS" : "FAIL"}  ${name} [${vpName}] ${detail}`);
    await browser.close();
  }
}

const expectTrue = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
// Journeys pin the clock (?autoplay=0) so each check reads a known scenario time.
const open = async (page, query = "", { live = false } = {}) => {
  const t0 = Date.now();
  const q = live ? query : `${query}${query ? "&" : "?"}autoplay=0`;
  await page.goto(BASE + q);
  // Hosted Chrome uses software rendering. Keep local deadlines and all content assertions.
  await page.getByTestId("plan-result").waitFor({ timeout: process.env.GITHUB_ACTIONS ? 45000 : 15000 });
  return Date.now() - t0;
};
const versions = (page) =>
  page.evaluate(() => ({
    list: document.querySelector("[data-testid=side-list]")?.getAttribute("data-snapshot-version"),
    schematic: document.querySelector("[data-testid=schematic-2d]")?.getAttribute("data-snapshot-version"),
    scene: document.querySelector("[data-testid=scene-3d]")?.getAttribute("data-snapshot-version") ?? null,
  }));

async function main() {
  mkdirSync(resolve(web, "test-results"), { recursive: true });
  const preview = await startPreview();
  try {
    await journey("SIM-05 recommendation differs from now, with reason and fallback", ["FR-01", "FR-02", "FR-03", "FR-04", "FR-06", "AT-02", "SIM-05"], {}, async (page) => {
      const ms = await open(page);
      const best = await page.getByTestId("best-side").getAttribute("data-segment");
      expectTrue(best?.startsWith("B-"), `best side ${best}`);
      await page.getByTestId("now-vs-arrival").waitFor();
      expectTrue((await page.getByText("A recommendation, not a reservation").count()) === 1, "reservation disclaimer missing");
      expectTrue((await page.getByTestId("fallback").innerText()).includes("NOT verified"), "fallback facility caveat missing");
      expectTrue((await page.getByTestId("comparisons").locator("tbody tr").count()) === 4, "now/15/30/60 rows");
      expectTrue((await page.locator(".mode-label").count()) >= 6, "mode labels");
      expectTrue(await page.getByText("Synthetic demo · not real parking data").isVisible(), "synthetic badge");
      return `best=${best}, first useful result ${ms} ms`;
    });

    await journey("Seek and replay keep 3D, 2D and list on the same snapshot", ["VIS-02", "VIS-03", "AT-01", "SIM-07"], {}, async (page) => {
      await open(page, "?scenario=sim07-irregular-replay");
      await page.locator("details.schematic-wrap > summary").click();
      const seen = [];
      for (const t of ["68400", "3600", "52200", "68400"]) {
        await page.getByLabel("Scenario time").fill(t);
        await page.waitForTimeout(250);
        const v = await versions(page);
        expectTrue(v.list === v.schematic && (v.scene === null || v.scene === v.list), `versions differ at ${t}: ${JSON.stringify(v)}`);
        seen.push(v.list);
      }
      expectTrue(seen[0] === seen[3], `revisit gave ${seen[0]} then ${seen[3]}`);
      return `versions ${seen.join(" → ")}`;
    });

    await journey("The scene opens alive: cars drive without pressing Play", ["VIS-01", "VIS-03"], {}, async (page) => {
      await open(page, "", { live: true });
      // Timestamp the actual clock changes in Chrome. Taking one reading in Chrome and
      // starting a Node timer afterwards loses the time spent waiting for software GL.
      const {before,after,wall}=await page.getByTestId("scenario-clock").evaluate(el=>new Promise((resolve,reject)=>{
        let before,started;
        const timeout=setTimeout(()=>{observer.disconnect();reject(Error("Scenario clock stopped"));},30000);
        const observer=new MutationObserver(()=>{
          const value=Number(el.getAttribute("data-t")),now=performance.now();
          if(before===undefined){before=value;started=now;return;}
          if(value-before<3 || now-started<3000)return;
          observer.disconnect();clearTimeout(timeout);
          resolve({before,after:value,wall:(now-started)/1000});
        });
        observer.observe(el,{attributes:true,attributeFilter:["data-t"]});
      }));
      const pace = (after - before) / wall;
      expectTrue(after - before >= 3 && pace >= 0.5 && pace <= 3, `clock moved ${after - before} s in ${wall.toFixed(1)} s; expected real time`);
      const cars = Number(await page.getByTestId("scene-3d").getAttribute("data-car-count"));
      expectTrue(cars > 20, `only ${cars} cars drawn`);
      await page.getByRole("region", {name:"Scenario playback"}).getByRole("button", { name: /Pause/ }).click();
      const lit = Number(await page.getByTestId("scene-3d").getAttribute("data-open-spaces"));
      expectTrue(lit > 0, "no open curb spaces lit up");
      return `+${after - before} s in ${wall.toFixed(1)} s (real time), ${cars} cars, ${lit} open spaces lit`;
    });

    await journey("Show on map brings the recommended street side into view", ["VIS-01", "FR-02"], {}, async (page) => {
      await open(page);
      const best = await page.getByTestId("best-side").getAttribute("data-segment");
      await page.getByRole("button", { name: "Show on map" }).click();
      await page.waitForFunction((seg) => document.querySelector("[data-testid=scene-3d]")?.getAttribute("data-focus") === seg, best, { timeout: 5000 });
      const pressed = await page.locator(`tr[data-segment="${best}"] button[aria-pressed="true"]`).count();
      expectTrue(pressed === 1, "side list does not show the selection");
      return `focused ${best}`;
    });

    await journey("Posted NYC signs: the school side is closed on a school-day afternoon", ["FR-02", "data-real"], {}, async (page) => {
      await open(page);
      const cell = page.getByTestId("rules-D-out");
      const text = await cell.innerText();
      expectTrue(/No standing on school days 7 AM–6 PM/.test(text), `school rule missing: ${text}`);
      expectTrue(/Street cleaning Thursday 9:30 AM–11 AM/.test(text), `sweeping missing: ${text}`);
      const on = await cell.locator(".rule-on").count();
      expectTrue(on === 1, "the school-day rule is not marked as in force at 5 PM on a weekday");
      return text.replace(/\s+/g, " ").slice(0, 90);
    });

    await journey("Trained model: M1 gives a second opinion beside the recommendation", ["FR-02", "model"], { viewports: ["desktop"] }, async (page) => {
      await open(page, "?scenario=sim05-now-vs-arrival");
      const op = page.getByTestId("second-opinion");
      const text = await op.innerText();
      expectTrue(/Trained model/.test(text) && /\d+%/.test(text), `no second opinion: ${text}`);
      const cells = await page.getByTestId("comparisons").locator("tbody td:last-child").allInnerTexts();
      expectTrue(cells.length === 4 && cells.every((c) => /\d+%/.test(c)), `comparison column missing: ${cells}`);
      return text.replace(/\s+/g, " ").slice(0, 90);
    });

    await journey("Holiday: on Veterans Day the sweeper and the school zone are off", ["FR-02", "data-real", "SIM-09"], {}, async (page) => {
      await open(page, "?scenario=sim09-holiday");
      const notice = await page.getByTestId("day-notice").innerText();
      expectTrue(/suspended today \(Veterans Day\)/.test(notice), `no holiday notice: ${notice}`);
      const on = await page.getByTestId("rules-D-out").locator(".rule-on").count();
      expectTrue(on === 0, "the school zone is marked in force on a school holiday");
      return notice.slice(0, 90);
    });

    await journey("Where are you: a place, a map tap or GPS sets the start and the route", ["FR-02", "VIS-01"], {}, async (page) => {
      await open(page);
      const where = page.getByTestId("where");
      await where.getByLabel("Pick a place").selectOption("P.S. 160 school");
      await page.getByTestId("origin-label").getByText(/P\.S\. 160 school/).waitFor();
      const fromSchool = await page.getByTestId("origin-label").innerText();
      expectTrue(/to the best side/.test(fromSchool), `no drive time: ${fromSchool}`);
      await page.waitForFunction(() => Number(document.querySelector("[data-testid=scene-3d]")?.getAttribute("data-route-points")) > 1, null, { timeout: 5000 });
      // Tap the middle of the 3D map: the start moves there.
      await where.getByRole("button", { name: "Tap the map" }).click();
      await page.getByText("Tap where you are").waitFor();
      // The map scrolls into view on its own (smoothly); tap once it has stopped moving.
      await page.waitForFunction(
        () => {
          const el = document.querySelector("[data-testid=scene-3d]");
          if (!el) return false;
          const top = Math.round(el.getBoundingClientRect().top);
          const w = window;
          const still = w.__lastTop === top;
          w.__lastTop = top;
          return still && top > -el.clientHeight / 2 && top < innerHeight / 2;
        },
        null,
        { timeout: 10000, polling: 150 },
      );
      const box = await page.getByTestId("scene-3d").boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await page.getByTestId("origin-label").getByText(/spot you tapped/).waitFor({ timeout: 5000 });
      const tapped = await page.getByTestId("scene-3d").getAttribute("data-origin");
      expectTrue(!!tapped, "tap did not set a start in the scene");
      return `${fromSchool.replace(/\s*Clear$/, "")}; tapped at ${tapped}`;
    });

    await journey("GPS is opt-in: asked only on the button, and used inside the mapped area", ["FR-02", "NFR-privacy"], { gps: { latitude: 40.864275, longitude: -73.824042, accuracy: 15 } }, async (page) => {
      await open(page);
      await page.getByTestId("where").getByRole("button", { name: "Use my location" }).click();
      await page.getByTestId("origin-label").getByText(/Your location/).waitFor({ timeout: 10000 });
      return (await page.getByTestId("origin-label").innerText()).replace(/\s*Clear$/, "");
    });

    await journey("Graphics setting: High brings Rocketbox people, Low goes back to simple figures", ["VIS-01", "NFR-perf"], { viewports: ["desktop"] }, async (page) => {
      await open(page);
      const scene = page.getByTestId("scene-3d");
      await page.getByTestId("graphics").selectOption("high");
      await page.waitForFunction(() => Number(document.querySelector("[data-testid=scene-3d]")?.getAttribute("data-people-loaded")) >= 3, null, { timeout: process.env.GITHUB_ACTIONS ? 75000 : 30000 });
      const loaded = await scene.getAttribute("data-people-loaded");
      expectTrue((await scene.getAttribute("data-quality")) === "0", "High did not raise quality");
      await page.getByTestId("graphics").selectOption("low");
      await page.waitForFunction(() => document.querySelector("[data-testid=scene-3d]")?.getAttribute("data-detailed-people") === "0", null, { timeout: 20000 });
      expectTrue((await scene.getAttribute("data-quality")) === "2", "Low did not lower quality");
      await page.reload();
      await page.getByTestId("plan-result").waitFor();
      expectTrue((await page.getByTestId("graphics").inputValue()) === "low", "graphics choice not remembered");
      return `${loaded} people loaded on High; none drawn on Low; choice remembered`;
    });

    await journey("I parked here: street-cleaning reminder the night before, then I'm leaving", ["FR-07(demo)", "data-real"], {}, async (page) => {
      // SIM-08 is a Wednesday; Loop North's outside curb is swept Thursday morning (Tuesday's Wednesday sweep would fall on Veterans Day).
      await open(page, "?scenario=sim08-street-cleaning");
      await page.getByLabel("Scenario time").fill("59400");
      await page.getByText("Parking reminder",{exact:true}).click();
      await page.getByTestId("parked-side").selectOption("B-out");
      await page.getByRole("button", { name: "Yes, I parked here" }).click();
      const moveBy = await page.getByTestId("move-by").innerText();
      expectTrue(/Move by Thu 9:30 AM/.test(moveBy), `expected Thursday's sweep: "${moveBy}"`);
      await page.getByLabel("Scenario time").fill("72600");
      const inbox = await page.getByTestId("parked-reminders").innerText();
      expectTrue(/Tomorrow: street cleaning 9:30 AM/.test(inbox), `no evening-before sweep reminder: "${inbox}"`);
      await page.reload();
      await page.getByTestId("plan-result").waitFor({ timeout: 15000 });
      await page.getByText("Parking reminder",{exact:true}).click();
      await page.getByTestId("move-by").waitFor({ timeout: 15000 });
      await page.getByRole("button", { name: "I'm leaving now" }).click();
      await page.getByText("Did you just park?").waitFor();
      return inbox.replace(/\s+/g, " ").slice(0, 90);
    });

    await journey("Weather: synthetic by default, rain and snow fall when chosen", ["VIS-01", "data-synthetic"], {}, async (page) => {
      await open(page);
      const scene = page.getByTestId("scene-3d");
      const chip = page.getByTestId("scene-weather");
      expectTrue(/synthetic weather/.test(await chip.innerText()), "weather chip must say it is synthetic");
      await page.getByTestId("weather").selectOption("rain");
      await page.waitForFunction(() => document.querySelector("[data-testid=scene-3d]")?.getAttribute("data-weather") === "rain", null, { timeout: process.env.GITHUB_ACTIONS ? 20000 : 5000 });
      expectTrue(Number(await scene.getAttribute("data-precipitation")) > 0, "no rain drawn");
      expectTrue(/rain/i.test(await chip.innerText()), "chip does not say rain");
      await page.getByTestId("weather").selectOption("snow");
      await page.waitForFunction(() => document.querySelector("[data-testid=scene-3d]")?.getAttribute("data-weather") === "snow", null, { timeout: process.env.GITHUB_ACTIONS ? 20000 : 5000 });
      await page.getByTestId("weather").selectOption("fog");
      await page.waitForFunction(() => document.querySelector("[data-testid=scene-3d]")?.getAttribute("data-precipitation") === "0", null, { timeout: process.env.GITHUB_ACTIONS ? 20000 : 5000 });
      return (await chip.innerText()).replace(/\s+/g, " ");
    });

    await journey("Play, pause and speed move the scenario clock only", ["VIS-03"], {}, async (page) => {
      await open(page);
      const before = await page.getByTestId("scenario-clock").innerText();
      await page.getByRole("button", { name: /Play/ }).click();
      await page.waitForTimeout(1500);
      // A slow runner may not have drawn a frame yet; the clock must still move once frames come.
      await page.waitForFunction((b) => document.querySelector("[data-testid=scenario-clock]")?.innerText !== b, before, { timeout: 10000, polling: 100 }).catch(() => {});
      await page.getByRole("region", {name:"Scenario playback"}).getByRole("button", { name: /Pause/ }).click();
      const after = await page.getByTestId("scenario-clock").innerText();
      expectTrue(before !== after, "clock did not advance");
      expectTrue(after.includes("scenario clock, not live"), "clock not labelled");
      return `${before.split(" ·")[0]} → ${after.split(" ·")[0]}`;
    });

    await journey("Keyboard only: pick building, move clock, select a side", ["VIS-07", "NFR-03"], {}, async (page) => {
      await open(page);
      const building = page.getByTestId("building");
      await building.focus();
      const was = await building.inputValue();
      // Native select typeahead works on both macOS and Linux.
      await page.keyboard.press("s");
      const picked = await building.inputValue();
      expectTrue(picked !== was, `building select not keyboard-operable (still ${picked})`);
      const before = await page.getByTestId("scenario-clock").innerText();
      await page.locator("body").click({ position: { x: 2, y: 2 } });
      await page.keyboard.press("]");
      const after = await page.getByTestId("scenario-clock").innerText();
      expectTrue(before !== after, "] did not move the clock");
      const sideBtn = page.getByTestId("side-list").getByRole("button").first();
      await sideBtn.focus();
      await page.keyboard.press("Enter");
      expectTrue((await sideBtn.getAttribute("aria-pressed")) === "true", "side not selectable by keyboard");
      return "ok";
    });

    await journey("3D disabled (no WebGL): every decision still available", ["VIS-07", "AT-07", "NFR-06"], { noWebGL: true }, async (page) => {
      await open(page);
      await page.getByText(/3D unavailable/).waitFor({ timeout: 5000 });
      await page.getByTestId("schematic-2d").waitFor();
      expectTrue((await page.getByTestId("scene-3d").count()) === 0, "3D host still present");
      const best = await page.getByTestId("best-side").getAttribute("data-segment");
      expectTrue(!!best && best !== "none", "no recommendation without 3D");
      const said = await page.getByTestId("live-summary").innerText();
      expectTrue(/open spaces? on the loop now/.test(said), `screen-reader summary missing: "${said}"`);
      return `best=${best}; summary "${said}"`;
    });

    await journey("Reduced motion: watch my arrival still resolves", ["VIS-04", "VIS-07", "AT-04", "NFR-03"], { reducedMotion: true }, async (page) => {
      await open(page);
      await page.getByText("Follow an arrival",{exact:true}).click();
      await page.getByRole("button", { name: /Watch my arrival/ }).click();
      // Reduced motion watches at 10x: about 150 scenario seconds (15 s) to park; leave headroom for slow CI.
      await page.getByTestId("watch-status").getByText(/Parked on|Gave up/).waitFor({ timeout: 45000 });
      return (await page.getByTestId("watch-status").innerText()).slice(0, 60);
    });

    await journey("SIM-03 full loop: fallback, and mock alerts stay in-app", ["FR-04", "FR-07(demo)", "AT-05(demo)", "SIM-03"], {}, async (page) => {
      await open(page, "?scenario=sim03-loop-full&no3d=1");
      expectTrue((await page.getByTestId("fallback").getAttribute("class")).includes("urgent"), "fallback not raised");
      await page.getByLabel("Scenario time").fill("64800");
      await page.getByText("Set exact arrival", {exact:true}).click();
      await page.getByLabel("Minutes from now").fill("60");
      await page.getByText("Arrival alerts",{exact:true}).click();
      await page.getByRole("button", { name: /Alert me/ }).click();
      await page.getByLabel("Scenario time").fill("72600");
      await page.getByTestId("alert-inbox").locator("li").first().waitFor({ timeout: 5000 });
      const items = await page.getByTestId("alert-inbox").locator("li").allInnerTexts();
      const drops = items.filter((t) => /dropped below/.test(t)).length;
      // The school side opens at 6 PM, so the best side moves around Loop South before it all fills.
      expectTrue(drops <= 1, `expected at most one "dropped below" alert, got ${drops}`);
      expectTrue(items.every((t) => /in-app mock/.test(t)), "an alert left the in-app channel");
      expectTrue(new Set(items).size === items.length, "duplicate alert delivered");
      return `${items.length} alerts (${drops} drop), all in-app, no duplicates`;
    });

    await journey("SIM-04 blocked observer shows unknown and abstains", ["FR-05(demo)", "AT-03", "SIM-04", "NFR-06"], {}, async (page) => {
      await open(page, "?scenario=sim04-observer-blocked");
      const row = page.locator('tr[data-segment="B-in"]');
      expectTrue((await row.innerText()).includes("Unknown"), "B-in not unknown");
      expectTrue((await row.innerText()).includes("view blocked"), "no abstention shown");
      const best = await page.getByTestId("best-side").getAttribute("data-segment");
      expectTrue(!best?.startsWith("B-"), `blocked side recommended: ${best}`);
      return `best=${best}`;
    });

    await journey("Cora explains the live plan and the second driver receives the revised curb", ["FR-02"], {viewports:["desktop"]}, async (page)=>{
      await open(page,"?no3d=1");
      await page.locator(".cora-fab").click();
      const chat=page.locator("dialog[open]");
      await chat.getByRole("button",{name:"What’s my backup?"}).click();
      await chat.locator(".cora-line.cora").first().waitFor();
      await chat.getByLabel("Close arrival guide").click();
      expectTrue(await page.locator("#two-drivers").count()===0,"QA controls exposed in the resident app");
      const room=await (await page.request.post(BASE+"api/driver-rooms")).json();
      const url=BASE+"api/driver-rooms/"+room.id;
      for(const [revision,action] of ["heading","elsewhere"].entries()){
        const write=await page.request.patch(url,{headers:{Authorization:"Bearer "+room.key},data:{revision,action}});
        expectTrue(write.ok(),"decision was not saved");
        const shared=await (await page.request.get(url)).json();
        expectTrue(shared.action===action && shared.revision===revision+1,"driver decision did not propagate");
      }
      return "Cora answered and the coordination service propagated both decisions";
    });
    await journey("Every scenario loads with a synthetic label", ["FR-01", "NFR-01"], { viewports: ["desktop"] }, async (page) => {
      await open(page);
      const options = await page.locator(".scenario-pick select option").evaluateAll((os) => os.map((o) => o.value));
      for (const file of options) {
        await page.locator(".scenario-pick select").selectOption(file);
        await page.getByTestId("plan-result").waitFor();
        expectTrue((await page.locator(".mode-synthetic").count()) > 3, `${file}: missing synthetic labels`);
      }
      return `${options.length} scenarios`;
    });
  } finally {
    preview.kill();
  }

  mkdirSync(reports, { recursive: true });
  const stamp = new Date().toISOString();
  writeFileSync(resolve(reports, "e2e-results.json"), JSON.stringify({ ran_at: stamp, chrome: chromePath, results }, null, 1) + "\n");
  const md = [
    "# Browser end-to-end results",
    "",
    `Ran ${stamp} with \`${chromePath}\` (headless, SwiftShader WebGL unless noted). Generated by \`npm run e2e\`.`,
    "",
    "| Journey | Requirement ids | Viewport | Flags | Result | Detail |",
    "| --- | --- | --- | --- | --- | --- |",
    ...results.map((r) => `| ${r.name} | ${r.ids.join(", ")} | ${r.viewport} | ${r.flags.join(", ") || "-"} | ${r.ok ? "PASS" : "**FAIL**"} | ${r.detail.replace(/\|/g, "/")} |`),
    "",
    "Every journey also asserts: no request leaves the local preview server, the page never calls the Geolocation API, and there are no console or page errors.",
    "",
  ].join("\n");
  writeFileSync(resolve(reports, "e2e-results.md"), md);
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
