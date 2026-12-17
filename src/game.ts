import { campaign } from "./level";
import { createCampaign, type CampaignPhysics } from "./campaign";
type Physics = CampaignPhysics & {
  advance: (seconds: number, x: number, z: number) => number;
  reset: () => void;
};

const clock = document.getElementById("clock")!;
const win = document.querySelector<HTMLDialogElement>("#win")!;
const recordKey = "ballmarcher.bridges.best";

function format(value: number) {
  const cs = Math.floor(value * 100);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(Math.floor(cs / 6000))}:${two(Math.floor(cs / 100) % 60)}.${two(cs % 100)}`;
}

function finish(elapsed: number) {
  let best = elapsed;
  try {
    const saved = Number(localStorage.getItem(recordKey));
    if (saved > 0) best = Math.min(saved, elapsed);
    localStorage.setItem(recordKey, String(best));
  } catch {
    /* Storage may be disabled in an embedded browser. */
  }
  document.getElementById("result")!.textContent = format(elapsed);
  document.getElementById("best")!.textContent =
    `Лучшее время: ${format(best)}`;
  win.showModal();
}

export async function loadGame(
  onLevel: (yaw: number) => void,
  stick: Readonly<{ x: number; y: number }>,
) {
  const response = await fetch(`${import.meta.env.BASE_URL}physics.wasm`);
  if (!response.ok) throw Error(`WASM: ${response.status}`);
  const { instance } = await WebAssembly.instantiate(
    await response.arrayBuffer(),
  );
  const physics = instance.exports as unknown as Physics;
  const level = campaign
    ? createCampaign(physics, onLevel)
    : createBridges(physics);
  return {
    ...level,
    reset() {
      win.close();
      level.reset();
    },
    frame(
      dt: number,
      keys: Set<string>,
      yaw: number,
      pitch: number,
      radius: number,
      data: Float32Array,
      fast: boolean,
    ) {
      const down = (key: string, arrow: string) =>
        Number(keys.has(key) || keys.has(arrow));
      const dx =
        stick.x + down("KeyD", "ArrowRight") - down("KeyA", "ArrowLeft");
      const dz = stick.y + down("KeyS", "ArrowDown") - down("KeyW", "ArrowUp");
      const c = Math.cos(yaw),
        s = Math.sin(yaw);
      return level.frame(
        dt,
        dx * c + dz * s,
        dz * c - dx * s,
        yaw,
        pitch,
        radius,
        data,
        fast,
      );
    },
  };
}

function createBridges(physics: Physics) {
  const state = new Float32Array(
    physics.memory.buffer,
    physics.advance(0, 0, 0),
    52,
  );
  const uniforms = state.subarray(0, 48);
  return {
    menu: undefined,
    play: undefined,
    titleSound: undefined,
    effect: undefined,
    start: undefined,
    canLook: undefined,
    pause: undefined,
    benchmark: undefined,
    reset() {
      physics.reset();
      physics.advance(0, 0, 0);
      clock.textContent = format(0);
    },
    frame(
      dt: number,
      xForce: number,
      zForce: number,
      yaw: number,
      pitch: number,
      radius: number,
      data: Float32Array,
    ) {
      const c = Math.cos(yaw),
        s = Math.sin(yaw);
      const wasFinished = state[49];
      physics.advance(dt, xForce, zForce);
      if (dt && !wasFinished) clock.textContent = format(state[48]);
      if (state[49] && !wasFinished) finish(state[48]);
      const x = state[0],
        y = Math.max(state[1], -1),
        z = state[2];
      const dist = radius * Math.cos(pitch);
      data.set(
        [
          x + dist * s,
          y + radius * Math.sin(pitch),
          z + dist * c,
          0,
          x,
          y,
          z,
          0,
        ],
        4,
      );
      data.set(uniforms, 16);
      return { fell: !!state[50], finished: !!state[49] };
    },
  };
}
