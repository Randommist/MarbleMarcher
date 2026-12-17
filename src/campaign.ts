import { createMusic } from "./music";
import { t } from "./language";
// Camera, goal and overlays adapted from CodeParade's Scene.cpp and Overlays.cpp.
// Copyright (C) 2018 CodeParade. GPL-2.0-or-later, see public/marble/COPYING.txt.
import { Progress } from "./records";
import { levelMenu, frameTime } from "./progress";
import { initial } from "./level";
import {
  mix,
  blendAngle,
  createFlight,
  morph,
  MORPH_END,
  FLIGHT_END,
} from "./flight";

export type CampaignPhysics = {
  memory: WebAssembly.Memory;
  campaign_load(index: number): number;
  level_count(): number;
  level_name(index: number): number;
  level_name_len(index: number): number;
  campaign_advance(seconds: number, x: number, z: number): number;
};

const $ = (id: string) => document.getElementById(id)!;
const audioPath = (id: string, music = false) =>
  assets + id + (music ? ".ogg" : ".wav");
const assets = import.meta.env.BASE_URL + "marble/";
function soundtrack() {
  const music = createMusic();
  let currentTrack = -1;
  music.loop = true;
  music.volume = 0.32;
  const clips = new Map(
    [
      "menu_hover",
      "menu_click",
      "count_down",
      "count_go",
      "goal",
      "shatter",
      "bounce1",
      "bounce2",
      "bounce3",
    ].map((id) => [id, new Audio(audioPath(id))]),
  );
  let started = false,
    muted = false,
    paused = false;
  const muteKey = "marblemarcher.muted.v1";
  try {
    muted = localStorage.getItem(muteKey) === "true";
  } catch {
    /* Storage may be disabled. */
  }
  function sync() {
    $("audio-option").setAttribute("aria-checked", String(!muted));
    $("sound").setAttribute("aria-pressed", String(!muted));
    $("sound").title = muted ? t("Включить звук") : t("Выключить звук");
    if (!started || muted || paused || document.hidden) {
      music.pause();
      for (const sound of clips.values()) sound.pause();
    } else if (music.paused) void music.play().catch(() => {});
  }
  sync();
  document.addEventListener("visibilitychange", sync);
  $("audio-option").onclick = () => $("sound").click();
  $("sound").onclick = () => {
    muted = !muted;
    try {
      localStorage.setItem(muteKey, String(muted));
    } catch {
      /* Session only. */
    }
    sync();
  };
  return {
    start(track: number) {
      if (track !== currentTrack) {
        music.src = audioPath(
          track === 5 ? "menu" : track === 0 ? "credits" : "level" + track,
          true,
        );
        music.loop = track !== 0;
        currentTrack = track;
      }
      started = true;
      paused = false;
      sync();
    },
    pause(value: boolean) {
      paused = value;
      sync();
    },
    play(id: string, volume = 1) {
      if (
        muted ||
        document.hidden ||
        (!id.startsWith("menu_") && (paused || !started))
      )
        return;
      const sound = clips.get(id)!;
      sound.volume = volume;
      sound.currentTime = 0;
      void sound.play().catch(() => {});
    },
  };
}

type Vector = number[] | Float32Array;
const cross = (a: Vector, b: Vector) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const worldUp = [0, 1, 0];
const worldRight = [1, 0, 0];

function direction(yaw: number, pitch: number, up: Vector, right: Vector) {
  const back = cross(right, up);
  const x = Math.sin(yaw) * Math.cos(pitch),
    y = Math.sin(pitch),
    z = Math.cos(yaw) * Math.cos(pitch);
  return back.map((v, j) => right[j] * x + up[j] * y + v * z);
}

function view(
  data: Float32Array,
  eye: number[],
  dir: number[],
  up: Vector,
  ceiling: number,
) {
  data.set(eye, 4);
  for (let j = 0; j < 3; j++) data[8 + j] = eye[j] - dir[j];
  data.set(up, 36);
  data[39] = ceiling;
}

export function createCampaign(
  physics: CampaignPhysics,
  onLevel: (yaw: number) => void,
) {
  const audio = soundtrack();
  const decoder = new TextDecoder();
  const names = Array.from({ length: physics.level_count() }, (_, i) =>
    decoder.decode(
      new Uint8Array(
        physics.memory.buffer,
        physics.level_name(i),
        physics.level_name_len(i),
      ),
    ),
  );
  const progress = new Progress(names);
  let index = progress.resume;
  // The address is stable across loads. Rust owns the only level table.
  const state = new Float32Array(
    physics.memory.buffer,
    physics.campaign_load(index),
    40,
  );
  const uniforms = state.subarray(0, 20);
  const right = state.subarray(32, 35),
    up = state.subarray(36, 39);
  const title = $("campaign-title"),
    clock = $("campaign-clock"),
    runClock = $("run-clock"),
    hint = $("start-hint");
  const count = $("count"),
    arrow = $("arrow"),
    badge = $("level-picker");
  const begin = $("begin");
  function updateBegin() {
    begin.textContent =
      progress.completed === names.length
        ? t("С начала")
        : progress.completed > 0 || progress.lastOpen > 0
          ? t("Продолжить")
          : t("Играть");
  }
  const win = $("win") as HTMLDialogElement;
  const next = $("next");
  let flight: ReturnType<typeof createFlight>;
  let rendered: Float32Array | undefined;
  let eye = [0, 0, 0],
    smooth = { ...initial };
  let source: Float32Array | undefined;
  let orbit = MORPH_END,
    waiting = true,
    countdown = 180;
  let previous = "",
    displayedFrame = -1;
  let goalFrames = 0,
    complete = false;
  let goalBall: number[] = [],
    velocity: number[] = [];

  // As in Scene.cpp, the cumulative clock is for a full replay after
  // finishing the campaign. Deaths and retries keep the clock running.
  let runFrames: number | undefined;
  const milestone = () => index === 14 || index === names.length - 1;

  const openMenu = levelMenu(progress, (level) => {
    const fromTitle = document.body.classList.contains("at-title");
    if (fromTitle) rendered = undefined;
    load(level, false);
    if (fromTitle) start(true);
  });
  const track = () => (index < 9 ? 1 : index < 15 ? 2 : index < 21 ? 3 : 4);
  function load(level: number, advance: boolean) {
    updateBegin();
    win.close();
    // Snapshot the displayed scene before loading the next level into the
    // shared WASM view. This also handles changing levels mid-flight.
    source = advance || level !== index ? rendered?.slice(0, 40) : undefined;
    index = level;
    if (!advance || index === 0) {
      runFrames =
        index === 0 && progress.completed === names.length ? 0 : undefined;
      runClock.hidden = true;
    }
    physics.campaign_load(level);
    onLevel(state[28]);
    smooth = { ...initial };
    orbit = source ? 0 : MORPH_END;
    waiting = !advance;
    complete = false;
    countdown = 180;
    previous = "";
    goalFrames = 0;
    clock.classList.remove("record");
    flight = createFlight(source, state[29], state[28]);
    const name = names[index];
    document.title = "Marble Marcher · " + name;
    $("stage").setAttribute("aria-label", name);
    title.textContent = name;
    badge.querySelector("span")!.textContent =
      String(index + 1).padStart(2, "0") + " / " + names.length;
    badge.title =
      (document.body.classList.contains("touch")
        ? t("Выбор уровня")
        : t("Выбор уровня (L)")) +
      " · " +
      name;
    document.body.classList.toggle("playing", !waiting);
    hint.hidden = title.hidden = !waiting || orbit < MORPH_END;
    arrow.hidden = clock.hidden = true;
    count.textContent = "";
    $("intro").hidden = true;
    if (advance) audio.start(track());
    else audio.pause(true);
  }

  function start(skipFlight = false) {
    if (!waiting && (!skipFlight || orbit === FLIGHT_END)) return;
    // Movement starts a waiting round, but never discards a level change.
    if (skipFlight || orbit >= MORPH_END) {
      orbit = FLIGHT_END;
      source = undefined;
    }
    waiting = false;
    document.body.classList.add("playing");
    title.hidden = hint.hidden = true;
    audio.start(track());
  }
  function reset() {
    physics.campaign_load(index);
    start(true);
    audio.start(track());
    countdown = 180;
    previous = "";
    smooth = { ...initial };
    goalFrames = 0;
    clock.classList.remove("record");
    complete = false;
  }
  function follow(
    dt: number,
    yaw: number,
    pitch: number,
    radius: number,
    data: Float32Array,
  ) {
    if (orbit < FLIGHT_END) {
      const { pos, dir, up: cameraUp, zoom } = flight(orbit);
      const r = state[3] * initial.radius;
      eye = pos.map((v, j) =>
        mix(v, state[j] + r * (dir[j] + worldUp[j] * 0.1), zoom),
      );
      if (source && orbit < MORPH_END) morph(data, source, orbit);
      view(data, eye, dir, cameraUp, state[30]);
      return;
    }
    const k = 1 - Math.pow(0.75, dt * 60);
    smooth.yaw = blendAngle(smooth.yaw, yaw, k);
    smooth.pitch = mix(smooth.pitch, pitch, k);
    smooth.radius = mix(smooth.radius, radius, 1 - Math.pow(0.85, dt * 60));
    const r = state[3] * smooth.radius;
    const dir = direction(smooth.yaw, smooth.pitch, up, right);
    eye = dir.map((v, j) => state[j] + r * (v + up[j] * 0.1));
    view(data, eye, dir, up, state[30]);
  }

  function finish() {
    complete = true;
    if (document.pointerLockElement) document.exitPointerLock();
    const last = index === names.length - 1;
    $("win-title").textContent = last
      ? progress.completed === names.length
        ? t("Кампания пройдена!")
        : t("Финальная трасса пройдена!")
      : progress.best.slice(0, 15).every((t) => t !== null)
        ? t("Первые 15 уровней пройдены!")
        : t("Planet Crusher пройден!");
    $("result").textContent =
      runFrames === undefined
        ? frameTime(state[20])
        : t("Итого") + " " + frameTime(Math.floor(runFrames));
    $("best").textContent = last
      ? t(
          "Спасибо за игру! Оригинал — CodeParade. Порт — Randommist. Музыка — PettyTheft.",
        )
      : t("Впереди ещё девять испытаний. Можно сделать перерыв.");
    next.textContent = last
      ? t("Начать с первого уровня")
      : t("Дальше") + " · " + names[index + 1];
    audio.start(0);
    win.showModal();
  }
  function advance() {
    load((index + 1) % names.length, true);
  }
  next.onclick = advance;
  function celebrate(dt: number, data: Float32Array) {
    const dist = state[3] * 6.5;
    const center = [0, 1, 2].map((j) => state[j + 4] + dist * up[j]);
    const end = Math.min(300, goalFrames + dt * 60);
    for (let i = Math.floor(goalFrames); i < Math.floor(end); i++) {
      const t = i * 0.01;
      const offset = direction(t, 0, up, right);
      for (let j = 0; j < 3; j++) {
        eye[j] = mix(eye[j], center[j] + offset[j] * dist * 3.5, t / 75);
        velocity[j] += (center[j] - goalBall[j]) * 0.005;
        goalBall[j] += velocity[j];
      }
      if (Math.hypot(...velocity) > state[3] * 0.02)
        velocity = velocity.map((v) => v * 0.95);
      smooth.yaw = blendAngle(smooth.yaw, t, t / 75);
      smooth.pitch = mix(smooth.pitch, 0.25, 0.01);
    }
    goalFrames = end;
    data.set(goalBall, 16);
    view(
      data,
      eye,
      direction(smooth.yaw, smooth.pitch, up, right),
      up,
      state[30],
    );
    if (end >= 300 && !complete) {
      if (milestone()) finish();
      else advance();
    }
  }
  function overlays(yaw: number, pitch: number) {
    if (index === 0) {
      const hint = $("intro");
      hint.hidden = waiting || countdown <= 0;
      if (!hint.hidden && !hint.childElementCount) {
        const goal = document.createElement("b");
        goal.textContent = t("Докати шар до красного флага");
        hint.append(
          goal,
          document.body.classList.contains("touch")
            ? t("Слева — шар, справа — камера")
            : t("WASD — шар, мышь — камера"),
        );
      }
    }
    if (waiting) return;
    const time = countdown > 0 ? -countdown : state[20];
    const label =
      time >= 60 ? "" : time < 0 ? String(Math.ceil(-time / 60)) : "GO!";
    if (label !== previous) {
      if (label) audio.play(label === "GO!" ? "count_go" : "count_down");
      previous = label;
      count.textContent = label;
    }
    if (label) {
      const f = time / 60 - Math.floor(time / 60);
      count.style.opacity = String(1 - f * f);
      count.style.transform = "translateX(-50%) scale(" + (0.8 + f * 0.2) + ")";
    }
    const hideClock = time < 60;
    if (clock.hidden !== hideClock) clock.hidden = hideClock;
    if (!hideClock && displayedFrame !== state[20]) {
      displayedFrame = state[20];
      clock.textContent = frameTime(displayedFrame);
    }
    const hideArrow = time < 0 || !!state[21];
    if (arrow.hidden !== hideArrow) arrow.hidden = hideArrow;
    if (hideArrow) return;
    const delta = [
      state[4] - state[0],
      state[5] - state[1],
      state[6] - state[2],
    ];
    const dx = dot(delta, right),
      dz = dot(delta, cross(right, up));
    const angle = yaw - Math.atan2(-dz, dx);
    const x = 520 - 270 * Math.abs((pitch * 2) / Math.PI);
    const horizontal =
      Math.min(innerWidth * 0.43, (x * innerHeight) / 720) * Math.cos(angle);
    const vertical = (250 / 720) * innerHeight * Math.sin(angle);
    arrow.style.transform = `translate(-50%, -50%) translate(${horizontal}px, ${vertical}px) rotate(${angle + Math.PI / 2}rad)`;
    arrow.style.opacity = String(
      0.4 * Math.min(1, Math.max(0, (Math.hypot(dx, dz) / state[3] - 5) / 30)),
    );
  }
  load(index, false);
  return {
    start,
    reset,
    play: () => {
      load(progress.resume, false);
      start(true);
    },
    titleSound: () => {
      audio.start(5);
    },
    effect: (click: boolean) =>
      audio.play(click ? "menu_click" : "menu_hover", click ? 0.42 : 0.22),
    menu: () =>
      document.body.classList.contains("at-title")
        ? openMenu(progress.resume)
        : openMenu(index),
    canLook: () => orbit === FLIGHT_END && !state[21],
    pause: (value: boolean) => audio.pause(value || waiting),
    benchmark(data: Float32Array, phase: number) {
      data.set(uniforms, 16);
      const r = state[29];
      view(
        data,
        [r * 2.5 * Math.sin(phase), r, r * 2.5 * Math.cos(phase)],
        direction(phase, 0.3, worldUp, worldRight),
        worldUp,
        state[30],
      );
    },
    frame(
      seconds: number,
      x: number,
      z: number,
      yaw: number,
      pitch: number,
      radius: number,
      data: Float32Array,
      fast: boolean,
    ) {
      const dt = Math.max(0, Math.min(0.25, seconds));
      const speed = fast ? 5 : 1;
      if (dt > 0 && waiting && (x || z)) start();
      // Split a display frame at the end of the flight so a slow frame
      // cannot delay the countdown or leave the clock a tick behind.
      const flightSeconds = Math.min(dt, (FLIGHT_END - orbit) / (60 * speed));
      const playSeconds = dt - flightSeconds;
      if (runFrames !== undefined && !waiting && dt > 0 && !complete) {
        const frames = playSeconds * 60;
        if (state[21])
          runFrames += milestone()
            ? 0
            : Math.min(frames * speed, 300 - goalFrames);
        else
          runFrames +=
            flightSeconds * 60 * speed +
            frames +
            Math.min(frames, countdown / speed) * (speed - 1);
        runClock.hidden = false;
        runClock.textContent =
          t("Забег") + " · " + frameTime(Math.floor(runFrames));
      }
      if (orbit < FLIGHT_END) {
        orbit += flightSeconds * 60 * speed;
        if (FLIGHT_END - orbit < 1e-7) orbit = FLIGHT_END;
        if (orbit >= MORPH_END) source = undefined;
        title.hidden = orbit < MORPH_END || (!waiting && orbit === FLIGHT_END);
        hint.hidden = !waiting || orbit < MORPH_END;
      }
      let fell = false;
      if (!waiting && orbit === FLIGHT_END && !state[21]) {
        const remaining = countdown / (60 * speed);
        countdown = Math.max(0, countdown - playSeconds * 60 * speed);
        if (countdown < 1e-7) countdown = 0;
        if (playSeconds > remaining) {
          physics.campaign_advance(playSeconds - remaining, x, z);
          if (state[22]) {
            fell = true;
            if (state[22] === 2) audio.play("shatter");
            reset();
            yaw = initial.yaw;
            pitch = initial.pitch;
            radius = initial.radius;
          } else if (state[21]) {
            progress.record(index, state[20]);
            updateBegin();
            clock.classList.toggle(
              "record",
              progress.best[index] === state[20],
            );
            audio.play("goal");
            goalBall = Array.from(state.slice(0, 3));
            velocity = Array.from(state.slice(24, 27));
          } else if (state[23] > 0.1) {
            const strength = state[23];
            audio.play(
              strength > 0.5
                ? "bounce1"
                : strength > 0.25
                  ? "bounce2"
                  : "bounce3",
              Math.min(1, strength * 4),
            );
          }
        }
      }
      data.set(uniforms, 16);
      if (orbit === FLIGHT_END) overlays(yaw, pitch);
      rendered = data;
      if (state[21]) celebrate(speed * playSeconds, data);
      else follow(dt, yaw, pitch, radius, data);
      return { fell, finished: complete };
    },
  };
}
