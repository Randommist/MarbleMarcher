import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { parseArgs } from "node:util";
import { chromium } from "playwright-core";
import { preview } from "vite";

const {
  values: { baseline, low },
} = parseArgs({
  options: { baseline: { type: "boolean" }, low: { type: "boolean" } },
});
const viewport = { width: 812, height: 375 };
const graphics = low
  ? { detail: "low", shadows: "low", aa: "off", scale: 60, auto: false }
  : {
      detail: "high",
      shadows: "high",
      aa: "fxaa",
      scale: 100,
      auto: false,
    };
const route = JSON.parse(
  readFileSync(new URL("./campaign-inputs.json", import.meta.url), "utf8"),
).find((r) => r.number === 12);
const directory = low ? ".bench/low" : ".bench";
const basePath = directory + "/baseline.json";
const resolution = [viewport.width, viewport.height]
  .map((size) => Math.round((size * graphics.scale) / 100))
  .join(" × ");
const aaName = low ? "Без сглаживания" : "FXAA";
const resetCommand = "npm run bench -- " + (low ? "--low " : "") + "--baseline";
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const save = (path, data) =>
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
const median = (values) =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
const previous = !baseline && existsSync(basePath) ? read(basePath) : null;

// Replay the same first 10 seconds repeatedly in a separate WASM instance.
// Exclude page loading, renderer work, compilation and initial warmup.
async function physics(page) {
  return page.evaluate(async ({ number, headings, frames }) => {
    const { instance } = await WebAssembly.instantiate(
      await (await fetch("./physics.wasm")).arrayBuffer(),
    );
    const {
      memory,
      campaign_load: load,
      campaign_advance: step,
    } = instance.exports;
    const state = new Float32Array(memory.buffer, load(number - 1), 40);
    const directions = headings
      .slice(0, 10)
      .map((a) => [
        Math.cos((a * Math.PI) / 180),
        Math.sin((a * Math.PI) / 180),
      ]);
    const run = () => {
      load(number - 1);
      for (const [x, z] of directions)
        for (let i = 0; i < frames; i++) step(1 / 60, x, z);
      if (state[20] !== 600)
        throw Error("Маршрут физики изменился, сравнение прервано");
    };
    for (let i = 0; i < 10; i++) run();
    return Array.from({ length: 7 }, () => {
      const start = performance.now();
      for (let i = 0; i < 30; i++) run();
      return (performance.now() - start) / 30;
    });
  }, route);
}

async function orbit(page) {
  await page.click("#title-actions [data-go=settings]");
  await page.click("#advanced");
  await page.click("#run");
  await page.waitForSelector("#results[open]", { timeout: 60000 });
  const conditions = await page.innerText("#conditions");
  if (!conditions.includes(resolution) || !conditions.includes(aaName))
    throw Error(conditions);
  const rows = await page
    .locator("#results tbody tr")
    .evaluateAll((rows) =>
      rows.map((row) => Array.from(row.cells, (c) => c.textContent)),
    );
  await page.locator("#results .icon").click();
  const result = {};
  for (const [api, fps, , p95, gpu] of rows) {
    result[api + " FPS"] = Number(fps);
    result[api + " P95, мс"] = Number(p95);
    if (gpu !== "—") result[api + " GPU, мс"] = Number(gpu);
  }
  if (
    !rows.length ||
    Object.values(result).some((n) => !Number.isFinite(n) || n <= 0)
  )
    throw Error("Нет корректных замеров");
  return result;
}

async function measure(browser, url) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  await page.addInitScript(
    ({ graphics, number }) => {
      localStorage.setItem(
        "marblemarcher.graphics.v1",
        JSON.stringify(graphics),
      );
      localStorage.setItem("marblemarcher.open.v1", String(number - 1));
    },
    { graphics, number: route.number },
  );
  await page.goto(url);
  await page.waitForSelector("#run:enabled", { state: "attached" });
  const gpu = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown";
  });
  const profile = {
    version: 1,
    browser: browser.version(),
    cpu: cpus()[0].model,
    gpu,
    viewport,
    graphics,
    route,
  };
  if (previous && JSON.stringify(previous.profile) !== JSON.stringify(profile))
    throw Error("Профиль изменился. Для новой базы запусти " + resetCommand);
  console.log(`Уровень 12 · ${resolution} · ${aaName} · фиксированный масштаб`);
  const samples = { "WASM 600 шагов, мс": await physics(page) };
  for (let i = 1; i <= 3; i++) {
    console.log("Облёт " + i + " из 3…");
    const pass = await orbit(page);
    for (const [key, value] of Object.entries(pass))
      (samples[key] ??= []).push(value);
  }
  const metrics = Object.fromEntries(
    Object.entries(samples).map(([key, values]) => {
      if (values.length !== (key.startsWith("WASM") ? 7 : 3))
        throw Error("Неполный замер " + key);
      return [key, median(values)];
    }),
  );
  if (
    previous &&
    JSON.stringify(Object.keys(previous.metrics)) !==
      JSON.stringify(Object.keys(metrics))
  )
    throw Error(
      "Набор доступных метрик изменился. База сохранена без изменений.",
    );
  return { date: new Date().toISOString(), profile, samples, metrics };
}

const executablePath =
  process.env.CHROME_PATH ||
  [
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
  ].find(existsSync);
if (!executablePath) throw Error("Укажи путь к Chromium в CHROME_PATH");
const server = await preview({
  preview: { host: "127.0.0.1", port: 0, open: false },
});
let browser;
try {
  browser = await chromium.launch({ executablePath, headless: true });
  const result = await measure(browser, server.resolvedUrls.local[0]);
  mkdirSync(directory, { recursive: true });
  save(directory + "/latest.json", result);
  if (!previous) {
    save(basePath, result);
    console.log("Сохранена база " + basePath);
  }
  const rows = Object.entries(result.metrics).map(([metric, value]) => {
    const before = previous?.metrics[metric];
    const delta = before ? (value / before - 1) * 100 : 0;
    return {
      Метрика: metric,
      База: before?.toFixed(2) ?? "—",
      Сейчас: value.toFixed(2),
      Изменение: before ? (delta > 0 ? "+" : "") + delta.toFixed(1) + "%" : "—",
    };
  });
  console.table(rows);
  for (const [name, samples] of Object.entries(result.samples)) {
    if (
      Math.max(...samples) - Math.min(...samples) >
      0.15 * result.metrics[name]
    ) {
      console.warn(
        `Большой разброс (${name}) — ${samples.map((n) => n.toFixed(2)).join(", ")}. Повторите замер.`,
      );
    }
  }
  console.log("Для FPS лучше больше, для времени в мс — меньше.");
} finally {
  await browser?.close();
  await server.close();
}
