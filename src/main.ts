import { t, english, localize } from "./language";
import { createTouchControls } from "./touch";
import {
  presets,
  matchingPreset,
  nextScale,
  readGraphics,
  saveGraphics,
  detailUniforms,
  type Graphics,
  type Tier,
} from "./graphics";
import { menuNavigation, screenSaver } from "./menu";
import { webgl, webgpu, type API, type Renderer } from "./renderer";
import { campaign, initial } from "./level";
import { loadGame } from "./game";

localize(
  document.body,
  new URLSearchParams(location.search).get("lang") === "en" ? "en" : "ru",
);

const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const stage = $("stage");
const scale = $<HTMLInputElement>("scale");
const auto = $<HTMLInputElement>("auto");
const detail = $<HTMLSelectElement>("detail");
const shadows = $<HTMLSelectElement>("shadows");
const aa = $<HTMLSelectElement>("aa");
const options = $<HTMLFieldSetElement>("options");
const choices = document.querySelectorAll<HTMLButtonElement>("[data-preset]");
let graphics = readGraphics();
let renderScale = graphics.scale;
let limits = detailUniforms(graphics, campaign);
const run = $<HTMLButtonElement>("run");
const buttons: Record<API, HTMLButtonElement> = {
  "WebGL 2": $("gl"),
  WebGPU: $("gpu"),
};
const renderers = new Map<API, Renderer>();
const data = new Float32Array(64);
const compact = matchMedia("(max-width: 850px), (max-height: 660px)");
let current: Renderer | undefined;
let paused = false;
let dirty = true;
let width = 0,
  height = 0;
let frameStart = 0,
  lastSample = 0,
  sampleCount = 0,
  stable = 0;
const history: number[] = [];
let game: Awaited<ReturnType<typeof loadGame>> | undefined;
let finished = false;
let noticeUntil = 0;
if (campaign) {
  document.body.classList.add("campaign");
}
const title = $("title-screen");
const pauseMenu = $<HTMLDialogElement>("pause-menu");
const settings = $<HTMLDialogElement>("settings");
const controls = $<HTMLDialogElement>("controls");
let atTitle = campaign,
  saver = false,
  titleTime = 0,
  lastTitleFrame = 0;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
function showTitle(value: boolean) {
  const returning = !atTitle && value;
  atTitle = value;
  saver = false;
  document.body.classList.toggle("at-title", value);
  document.body.classList.remove("saving");
  title.hidden = !value;
  $("leave-saver").hidden = true;
  if (value) {
    document.title = "Marble Marcher";
    finished = false;
    keys.clear();
    clearPointers();
    game?.pause?.(true);
    if (returning) game?.titleSound?.();
  }
  resize();
  dirty = true;
}
function saveScreen(value: boolean) {
  saver = value;
  title.hidden = value;
  $("leave-saver").hidden = !value;
  document.body.classList.toggle("saving", value);
  titleTime = 0;
  resize();
}
$("leave-saver").onclick = () => saveScreen(false);
$("saver").onclick = () => saveScreen(true);
const cam = { ...initial };
const keys = new Set<string>();
const pointers = new Map<number, [number, number]>();
const stick = createTouchControls();
let clickOrigin: [number, number] | undefined;
function clearPointers() {
  clickOrigin = undefined;
  stick.reset();
  pointers.clear();
}

function message(text = "") {
  noticeUntil = 0;
  $("message").textContent = text;
  $("message").hidden = !text;
}

function fold(closed: boolean) {
  if (closed) settings.close();
  else if (!settings.open) settings.showModal();
  $("fold").setAttribute("aria-expanded", String(!closed));
}
function advanced(value: boolean) {
  $("settings-title").textContent = value ? t("Графика") : t("Настройки");
  $("basic").hidden = value;
  options.hidden = !value;
  run.hidden = !value;
  settings.scrollTop = 0;
  if (settings.open)
    (value ? $("settings-title") : $("advanced")).focus({
      preventScroll: true,
    });
}
settings.onclose = () => {
  $("fold").setAttribute("aria-expanded", "false");
  advanced(false);
};
settings.oncancel = (e) => {
  if (!options.hidden) {
    e.preventDefault();
    advanced(false);
  }
};
$("advanced").onclick = () => advanced(true);
$("fold").onclick = () => fold(false);
$("closePanel").onclick = () => (options.hidden ? fold(true) : advanced(false));

function resetMetrics() {
  sampleCount = lastSample = stable = 0;
  history.length = 0;
  $("fps").textContent = $("ms").textContent = "–";
  $("plot").setAttribute("points", "");
}

function resize() {
  // 100% = one pixel per CSS pixel, including on high-DPI phones.
  const factor =
    atTitle && !saver && !test
      ? Math.min(1, 1600 / innerWidth)
      : renderScale / 100;
  width = Math.max(1, Math.round(innerWidth * factor));
  height = Math.max(1, Math.round(innerHeight * factor));
  $("resolution").textContent = width + " × " + height;
  scale.title =
    Math.round((innerWidth * graphics.scale) / 100) +
    " × " +
    Math.round((innerHeight * graphics.scale) / 100);
  $("percent").textContent = `${scale.value}%`;
  if (
    current &&
    (current.canvas.width !== width || current.canvas.height !== height)
  ) {
    current.canvas.width = width;
    current.canvas.height = height;
  }
  dirty = true;
}

function activate(renderer: Renderer) {
  current = renderer;
  stage.replaceChildren(renderer.canvas);
  for (const [api, button] of Object.entries(buttons)) {
    button.setAttribute("aria-pressed", String(api === current.api));
  }
  resetMetrics();
  resize();
}

function metrics(now: number) {
  if (!lastSample) {
    lastSample = now;
    return;
  }
  sampleCount++;
  const elapsed = now - lastSample;
  if (elapsed < 500) return;
  const fps = (1000 * sampleCount) / elapsed;
  $("fps").textContent = String(Math.round(fps));
  $("ms").textContent = (elapsed / sampleCount).toFixed(1);
  lastSample = now;
  sampleCount = 0;
  history.push(fps);
  if (history.length > 38) history.shift();
  const max = Math.max(60, ...history) * 1.1;
  $("plot").setAttribute(
    "points",
    history
      .map(
        (f, i) => `${74 + 2 * (i + 1 - history.length)},${25 - (24 * f) / max}`,
      )
      .join(" "),
  );
  if (!graphics.auto || test || settings.open) return;
  // Require sustained spare capacity before increasing resolution.
  stable = fps > 48 ? stable + 1 : 0;
  if (fps < 28 || stable >= 5) {
    const target = nextScale(renderScale, graphics.scale, fps);
    if (renderScale !== target) {
      renderScale = target;
      resize();
    }
    stable = 0;
  }
}

function setPause(value: boolean) {
  keys.clear();
  paused = value;
  clearPointers();
  if (paused && document.pointerLockElement === stage)
    document.exitPointerLock();
  game?.pause?.(paused);
  $("toggle").title = document.body.classList.contains("touch")
    ? t("Пауза")
    : paused
      ? t("Продолжить (пробел)")
      : t("Пауза (пробел)");
  $("toggle")
    .querySelector("use")!
    .setAttribute("href", paused ? "#play" : "#pause");
  if (!paused) pauseMenu.close();
  message(!campaign && paused ? t("Пауза") : "");
  resetMetrics();
}

// Benchmark rAF presentation cadence. Each API gets a separate warm-up,
// followed by the same wall-clock camera path at the locked resolution.
const WARMUP = 2000,
  DURATION = 10000;
type Result = {
  api: API;
  fps: number;
  mean: number;
  p95: number;
  gpu: number[];
};
type Test = {
  original: Renderer;
  queue: Renderer[];
  results: Result[];
  start: number;
  last: number;
  intervals: number[];
  gpu: number[];
  lastQuery: number;
};
let test: Test | undefined;

function stop(reason = "") {
  if (!test) return;
  const restore = test.original;
  test = undefined;
  game?.pause?.(paused);
  document.body.classList.remove("testing");
  $("stop-test").hidden = true;
  if (atTitle) game?.titleSound?.();
  if (paused && campaign && !pauseMenu.open) pauseMenu.showModal();
  fold(true);
  options.disabled = false;
  $<HTMLButtonElement>("toggle").disabled = $<HTMLButtonElement>(
    "home",
  ).disabled = false;
  run.querySelector("span")!.textContent = t("Запустить тест");
  run.querySelector("use")!.setAttribute("href", "#gauge");
  if (renderers.has(restore.api)) activate(restore);
  message(reason);
}

function nextPass(t: Test) {
  const next = t.queue.shift();
  if (!next) {
    $("conditions").textContent =
      `${profileName()} · ${aaName()} · ${width} × ${height} · ${DURATION / 1000} с на API`;
    stop();
    const body = document.querySelector("tbody")!;
    body.replaceChildren();
    for (const row of t.results) {
      const tr = body.insertRow();
      const times = row.gpu.sort((a, b) => a - b);
      const gpu = times.length
        ? times[Math.floor(times.length / 2)].toFixed(2)
        : "—";
      for (const value of [
        row.api,
        row.fps.toFixed(1),
        row.mean.toFixed(1),
        row.p95.toFixed(1),
        gpu,
      ]) {
        tr.insertCell().textContent = value;
      }
    }
    $("notes").textContent =
      (t.results.length === 1 ? "Второй API недоступен. " : "") +
      "P95 — время, в которое уложились 95% кадров. GPU — медиана времени отрисовки, если доступен таймер. FPS ограничен частотой обновления браузера.";
    $<HTMLDialogElement>("results").showModal();
    return;
  }
  activate(next);
  t.start = t.last = t.lastQuery = 0;
  t.intervals = [];
  t.gpu = [];
  message(`${next.api} · Прогрев…`);
}

run.onclick = () => {
  if (test) return stop();
  if (!current) return;
  fold(true);
  pauseMenu.close();
  game?.pause?.(true);
  $("stop-test").hidden = false;
  document.body.classList.add("testing");
  keys.clear();
  clearPointers();
  options.disabled = true;
  $<HTMLButtonElement>("toggle").disabled = $<HTMLButtonElement>(
    "home",
  ).disabled = true;
  run.querySelector("span")!.textContent = t("Остановить тест");
  run.querySelector("use")!.setAttribute("href", "#close");
  const queue = [
    current,
    ...[...renderers.values()].filter((r) => r !== current),
  ];
  test = {
    original: current,
    queue,
    results: [],
    start: 0,
    last: 0,
    intervals: [],
    gpu: [],
    lastQuery: 0,
  };
  nextPass(test);
};

function benchmark(t: Test, now: number) {
  if (!t.start) t.start = now;
  if (now - t.start < WARMUP) return 0;
  if (!t.last) t.last = now;
  else {
    t.intervals.push(now - t.last);
    t.last = now;
  }
  const elapsed = now - t.start - WARMUP;
  if (elapsed >= DURATION && t.intervals.length) {
    const samples = t.intervals.sort((a, b) => a - b);
    const mean = samples.reduce((a, b) => a + b) / samples.length;
    t.results.push({
      api: current!.api,
      mean,
      fps: 1000 / mean,
      p95: samples[Math.ceil(samples.length * 0.95) - 1],
      gpu: t.gpu,
    });
    nextPass(t);
    return 0;
  }
  const label = `${current!.api} · ${Math.floor(elapsed / 1000)} / ${DURATION / 1000} с`;
  if ($("message").textContent !== label) message(label);
  return (elapsed * 2 * Math.PI) / DURATION;
}

function draw(dt: number, phase: number) {
  if (test && game?.benchmark) {
    data.set([width, height, 0, 0]);
    game.benchmark(data, phase);
  } else if (atTitle && !test) {
    if (!reduceMotion.matches || saver)
      titleTime += Math.max(0, Math.min(0.15, dt));
    data.set([width, height, 1, titleTime]);
    if (saver) screenSaver(data, titleTime);
  } else if (test || !game) {
    const yaw =
      0.54 + 0.39 * Math.max(0, 0.88 - width / height) + 0.39 * Math.sin(phase);
    const pitch = 0.14 + 0.23 * (1 - Math.cos(phase));
    const radius = 6.55 + 1.3 * (Math.cos(phase) - 1);
    const dist = radius * Math.cos(pitch);
    data.set([
      width,
      height,
      compact.matches ? 0 : 0.155,
      0,
      dist * Math.sin(yaw),
      radius * Math.sin(pitch),
      dist * Math.cos(yaw),
      0,
      0,
      0,
      0,
      0,
    ]);
    data.set([0, 0, 0, 1, 0, 0, 0, 0], 16);
  } else {
    data.set([width, height, 0, -0.14]);
    const state = game.frame(
      dt,
      keys,
      cam.yaw,
      cam.pitch,
      cam.radius,
      data,
      pointers.size > 0,
    );
    if (state.finished || state.fell) clearPointers();
    finished = state.finished;
    if (state.fell) {
      keys.clear();
      Object.assign(cam, initial);
      if (!campaign) message("Падение · Попробуй ещё раз");
      noticeUntil = frameStart + 1300;
    }
  }
  data.set(limits, 12);
  // Sample asynchronously; keep each callback bound to its pass, even if
  // the user switches API or cancels before the result is available.
  // Only record GPU samples once the timed part of this pass has started.
  if (test?.last && test.last - test.lastQuery >= 100) {
    const samples = test.gpu;
    test.lastQuery = test.last;
    current!.draw(data, graphics.aa, (ms) => samples.push(ms));
  } else current!.draw(data, graphics.aa);
}

function tick(now: number) {
  requestAnimationFrame(tick);
  if (document.hidden) return;
  if (
    atTitle &&
    !test &&
    !saver &&
    !dirty &&
    (reduceMotion.matches || now - lastTitleFrame < 1000 / 30 - 1)
  )
    return;
  lastTitleFrame = now;
  const dt = (now - frameStart) / 1000;
  frameStart = now;
  if (noticeUntil && now >= noticeUntil) message();
  if (!current || (!test && (paused || finished) && !dirty)) return;
  const measuring = !!test;
  const phase = test ? benchmark(test, now) : 0;
  if (measuring || (!paused && (!atTitle || saver))) metrics(now);
  draw(
    (paused && !measuring) ||
      measuring ||
      $<HTMLDialogElement>("results").open ||
      settings.open
      ? 0
      : dt,
    phase,
  );
  dirty = false;
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}
function zoom(factor: number) {
  if (paused || test || (game?.canLook && !game.canLook())) return;
  cam.radius = clamp(
    cam.radius * factor,
    campaign ? 5 : 3.2,
    campaign ? 30 : 10,
  );
  dirty = true;
}
function rotate(dx: number, dy: number) {
  if (paused || test || (game?.canLook && !game.canLook())) return;
  cam.yaw -= dx * 0.005;
  cam.pitch = clamp(
    cam.pitch + dy * (campaign ? 0.005 : 0.004),
    campaign ? -1.5707 : 0.29,
    campaign ? 1.5707 : 1.38,
  );
  dirty = true;
}
// A click captures the mouse for continuous turning. Drag works without lock.
stage.onpointerup = (e) => {
  if (
    e.pointerType === "mouse" &&
    clickOrigin &&
    Math.hypot(e.clientX - clickOrigin[0], e.clientY - clickOrigin[1]) < 4 &&
    !paused &&
    !document.pointerLockElement
  ) {
    stage.requestPointerLock?.()?.catch(() => {});
  }
  releasePointer(e);
};
document.onmousemove = (e) => {
  if (document.pointerLockElement === stage && !paused && !test && !finished)
    rotate(e.movementX, e.movementY);
};
document.onpointerlockchange = () => {
  clearPointers();
  if (
    !document.pointerLockElement &&
    !paused &&
    !atTitle &&
    !finished &&
    !test &&
    !document.querySelector("dialog[open]")
  )
    togglePause(true);
};
stage.oncontextmenu = (e) => e.preventDefault();
stage.onpointerdown = (e) => {
  if (test || finished) return;
  if (atTitle) {
    if (saver) saveScreen(false);
    return;
  }
  if (campaign && e.button === 2) {
    $("home").click();
    return;
  }
  if (paused && campaign) togglePause(false);
  else if (!paused) game?.start?.();
  if (campaign && e.pointerType === "mouse" && e.button === 0)
    clickOrigin = [e.clientX, e.clientY];
  fold(true);
  if (paused) return;
  if (!document.pointerLockElement) stage.setPointerCapture(e.pointerId);
  if (stick.begin(e)) return;
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
};
stage.onpointermove = (e) => {
  if (stick.move(e) || document.pointerLockElement) return;
  const prev = pointers.get(e.pointerId);
  if (!prev) return;
  const other = [...pointers.values()].find((p) => p !== prev);
  if (other) {
    zoom(
      Math.hypot(prev[0] - other[0], prev[1] - other[1]) /
        Math.max(1, Math.hypot(e.clientX - other[0], e.clientY - other[1])),
    );
  } else {
    rotate(e.clientX - prev[0], e.clientY - prev[1]);
  }
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
};
function releasePointer(e: PointerEvent) {
  if (e.pointerType === "mouse") clickOrigin = undefined;
  stick.end(e.pointerId);
  pointers.delete(e.pointerId);
}
stage.onpointercancel = stage.onlostpointercapture = releasePointer;
stage.onwheel = (e) => {
  if (!test && !atTitle)
    zoom(Math.exp(e.deltaY * (campaign ? 0.00138629 : 0.001)));
};
$("home").onclick = () => {
  game?.reset();
  finished = false;
  Object.assign(cam, initial);
  setPause(false);
  dirty = true;
};
function togglePause(value: boolean) {
  if (atTitle || test) return;
  setPause(value);
  if (campaign && value && !pauseMenu.open) pauseMenu.showModal();
  if (!value) frameStart = performance.now();
}
$("stop-test").onclick = () => stop();
$("continue").onclick = () => togglePause(false);
pauseMenu.oncancel = (e) => {
  e.preventDefault();
  togglePause(false);
};
const navigate = menuNavigation(
  (click) => game?.effect?.(click),
  () => {
    if (atTitle && !test) game?.titleSound?.();
  },
);
$("begin").onclick = () => game?.play?.();
for (const button of document.querySelectorAll<HTMLElement>("[data-go]")) {
  button.onclick = () => {
    switch (button.dataset.go) {
      case "title":
        $<HTMLDialogElement>("win").close();
        setPause(false);
        showTitle(true);
        break;
      case "settings":
        fold(false);
        break;
      case "controls":
        controls.showModal();
        break;
      case "restart":
        $("home").click();
        break;
      case "levels":
        $("level-picker").click();
        break;
    }
  };
}
const levelDialog = $<HTMLDialogElement>("levels");
$("level-picker").onclick = () => {
  if (!game?.menu || test || levelDialog.open) return;
  const wasPaused = paused;
  fold(true);
  if (!atTitle) setPause(true);
  levelDialog.onclose = () => {
    $("level-picker").blur();
    if (levelDialog.returnValue !== "selected" && paused && !finished)
      setPause(wasPaused);
    frameStart = performance.now();
  };
  game.menu();
};
$("win-levels").onclick = () => {
  $<HTMLDialogElement>("win").close();
  $("level-picker").click();
  levelDialog.addEventListener(
    "close",
    () => {
      if (finished) $<HTMLDialogElement>("win").showModal();
    },
    { once: true },
  );
};
$("retry").onclick = () => $("home").click();
$("win").oncancel = (e) => {
  e.preventDefault();
  $("home").click();
};
$("toggle").onclick = () => togglePause(!paused);
$("fullscreen-option").hidden = !document.fullscreenEnabled;
$("fullscreen-option").onclick = () => $("full").click();
if (!document.fullscreenEnabled) $("full").style.display = "none";
$("full").onclick = async () => {
  if (!document.fullscreenEnabled) return;
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    // Only fullscreenchange commits the actual state if the browser allows it.
  }
};
document.onfullscreenchange = () => {
  $("full").title = document.fullscreenElement
    ? t("Выйти из полноэкранного режима")
    : document.body.classList.contains("touch")
      ? t("На весь экран")
      : t("На весь экран (F)");
  $("fullscreen-option").setAttribute(
    "aria-checked",
    String(!!document.fullscreenElement),
  );
  $("full")
    .querySelector("use")!
    .setAttribute("href", document.fullscreenElement ? "#shrink" : "#expand");
};
window.onkeydown = (e) => {
  if (test) {
    if (e.code === "Escape") {
      e.preventDefault();
      stop();
    }
    return;
  }
  if (
    settings.open ||
    controls.open ||
    levelDialog.open ||
    $<HTMLDialogElement>("results").open
  )
    return;
  if (pauseMenu.open) {
    if (e.code === "KeyR") $("home").click();
    else if (e.code === "KeyL") $("level-picker").click();
    else if (e.code === "Space" || e.code === "KeyP") {
      e.preventDefault();
      togglePause(false);
    } else navigate(e, pauseMenu);
    return;
  }
  if (atTitle) {
    if (saver) {
      e.preventDefault();
      saveScreen(false);
      return;
    }
    if (e.code === "KeyL") $("level-picker").click();
    else if (e.code === "KeyF") $("full").click();
    else if (e.code === "KeyW" && !e.repeat) {
      $("begin").click();
      keys.add(e.code);
    } else navigate(e, $("title-actions"));
    return;
  }
  if (finished && !levelDialog.open && e.code === "KeyR")
    return $("home").click();

  if (test || document.querySelector("dialog[open]") || e.repeat) return;
  if (e.code === "Escape") {
    if ($("fold").getAttribute("aria-expanded") === "true") fold(true);
    else if (campaign && !document.pointerLockElement) {
      e.preventDefault();
      togglePause(!paused);
    }
    return;
  }
  if (e.target instanceof HTMLSelectElement && e.code.startsWith("Arrow"))
    return;
  if (e.code.startsWith("Arrow")) e.preventDefault();
  if (
    (e.code === "Space" || e.code === "KeyP") &&
    (e.target === document.body || document.pointerLockElement === stage)
  ) {
    e.preventDefault();
    togglePause(!paused);
  }
  if (e.code === "KeyL" && campaign) return $("level-picker").click();
  if (e.code === "KeyR") $("home").click();
  if (e.code === "KeyF" && document.fullscreenEnabled) $("full").click();
  if (!paused) {
    if (
      [
        "KeyW",
        "KeyS",
        "KeyA",
        "KeyD",
        "ArrowLeft",
        "ArrowRight",
        "ArrowUp",
        "ArrowDown",
        "Enter",
      ].includes(e.code)
    )
      game?.start?.(e.code === "Enter");
    keys.add(e.code);
  }
};
window.onkeyup = (e) => {
  // Returning false here would cancel native Space activation in the settings.
  keys.delete(e.code);
};
window.onblur = () => {
  keys.clear();
  clearPointers();
};
function profileName() {
  const preset = matchingPreset(graphics);
  return (
    Array.from(choices).find((b) => b.dataset.preset === preset)?.textContent ??
    t("Свои настройки")
  );
}
function aaName() {
  return graphics.aa === "off"
    ? t("Без сглаживания")
    : aa.selectedOptions[0].text;
}
function applyGraphics(value: Graphics, persist = true) {
  graphics = { ...value };
  if (persist) saveGraphics(graphics);
  limits = detailUniforms(graphics, campaign);
  renderScale = graphics.scale;
  detail.value = graphics.detail;
  shadows.value = graphics.shadows;
  aa.value = graphics.aa;
  auto.checked = graphics.auto;
  scale.valueAsNumber = graphics.scale;
  const tier = matchingPreset(graphics);
  for (const button of choices)
    button.setAttribute("aria-pressed", String(button.dataset.preset === tier));
  $("scale-label").textContent = graphics.auto
    ? t("Макс. масштаб")
    : t("Масштаб");
  resetMetrics();
  resize();
}
choices.forEach((button, index) => {
  button.onclick = () => applyGraphics(presets[button.dataset.preset as Tier]);
  button.onkeydown = (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const step = event.key === "ArrowLeft" ? -1 : 1;
    const next = choices[(index + step + choices.length) % choices.length];
    next.focus();
    next.click();
  };
});
detail.onchange = () =>
  applyGraphics({ ...graphics, detail: detail.value as Tier });
shadows.onchange = () =>
  applyGraphics({ ...graphics, shadows: shadows.value as Graphics["shadows"] });
aa.onchange = () =>
  applyGraphics({ ...graphics, aa: aa.value as Graphics["aa"] });
auto.onchange = () => applyGraphics({ ...graphics, auto: auto.checked });
scale.oninput = () =>
  applyGraphics({ ...graphics, scale: scale.valueAsNumber });
if (!campaign) {
  shadows.parentElement!.hidden = true;
  document.querySelector<HTMLLabelElement>('label[for="shadows"]')!.hidden =
    true;
}
applyGraphics(graphics, false);
window.onresize = () => {
  clearPointers();
  stop("Тест прерван: размер окна изменился");
  resize();
};
document.onvisibilitychange = () => {
  if (document.hidden) {
    stop("Тест прерван: вкладка скрыта");
  }
  keys.clear();
  clearPointers();
  frameStart = performance.now();
  resetMetrics();
};

function lost(api: API) {
  renderers.delete(api);
  buttons[api].disabled = true;
  stop();
  if (current?.api === api) {
    current = undefined;
    const fallback = renderers.values().next().value;
    if (fallback) activate(fallback);
  }
  run.disabled = !current;
  message(
    english
      ? t("Обнови страницу, чтобы повторить попытку.")
      : `Соединение с ${api} потеряно. Перезагрузите страницу для повтора.`,
  );
}

async function init() {
  showTitle(campaign);
  try {
    game = await loadGame((yaw) => {
      if (game && atTitle) showTitle(false);
      initial.yaw = yaw;
      Object.assign(cam, initial);
      finished = false;
      dirty = true;
      setPause(false);
      frameStart = performance.now();
    }, stick.axes);
    if (campaign) {
      $<HTMLButtonElement>("level-picker").disabled = false;
      showTitle(true);
    }
  } catch (error) {
    console.error(error);
    message(
      "Не удалось загрузить физику WebAssembly. Доступен тест рендеринга.",
    );
  }
  if (campaign && !game)
    return message(
      english
        ? t("Обнови страницу, чтобы повторить попытку.")
        : "Не удалось загрузить physics.wasm. Выполните npm run physics и обновите страницу.",
    );
  for (const api of ["WebGL 2", "WebGPU"] as const) {
    try {
      const renderer =
        api === "WebGPU"
          ? await webgpu(() => lost(api))
          : webgl(() => lost(api));
      renderers.set(api, renderer);
      buttons[api].disabled = false;
      buttons[api].onclick = () => activate(renderer);
      if (!current) activate(renderer);
      if (game) $<HTMLButtonElement>("begin").disabled = false;
    } catch (error) {
      console.warn(api, error);
      buttons[api].title =
        api === "WebGPU" && !isSecureContext
          ? t("Нужен HTTPS или localhost")
          : english
            ? `${api} unavailable`
            : `${api} недоступен`;
    }
  }
  if (!current)
    return message(
      english
        ? t("Устройство не поддерживает 3D-графику.")
        : "WebGL 2 и WebGPU недоступны. Проверьте аппаратное ускорение браузера.",
    );
  run.disabled = false;
}

requestAnimationFrame(tick);
void init();
