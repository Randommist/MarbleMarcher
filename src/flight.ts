// Camera flight adapted from CodeParade's Scene.cpp (UpdateOrbit/UpdateDeOrbit).
// Copyright (C) 2018 CodeParade. GPL-2.0-or-later, see public/marble/COPYING.txt.
export const MORPH_END = 400;
const ZOOM_START = 600;
export const FLIGHT_END = 800;

export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const blendAngle = (a: number, b: number, k: number) =>
  a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
const ease = (t: number) => (t * t) / (2 * t * (t - 1) + 1);

// Use the actual view at the flag, including the local vertical on planets.
// The camera looks down -Z. Project its up vector onto the view plane to
// recover the roll before gradually returning to world-up.
function orientation(scene: Float32Array) {
  const x = scene[4] - scene[8],
    y = scene[5] - scene[9],
    z = scene[6] - scene[10];
  const yaw = Math.atan2(x, z),
    pitch = Math.atan2(y, Math.hypot(x, z));
  const u = scene[36],
    v = scene[37],
    w = scene[38];
  const roll = Math.atan2(
    u * Math.cos(yaw) - w * Math.sin(yaw),
    v * Math.cos(pitch) -
      (u * Math.sin(yaw) + w * Math.cos(yaw)) * Math.sin(pitch),
  );
  return { yaw, pitch, roll };
}

// Precompute at the original 60 Hz and interpolate between ticks. In
// particular the heading is a recurrence, not a tween from a fixed yaw.
export function createFlight(
  scene: Float32Array | undefined,
  distance: number,
  targetYaw: number,
) {
  const pos = scene
    ? Array.from(scene.subarray(4, 7))
    : [8 * Math.sin(-2), 3, 8 * Math.cos(-2)];
  const start = scene ? orientation(scene) : { yaw: -2, pitch: 0.3, roll: 0 };
  let { yaw, pitch } = start;
  const path = [{ pos: pos.slice(), yaw, pitch }];
  for (let i = 0; i < FLIGHT_END; i++) {
    pos[0] = mix(pos[0], distance * 2.5 * Math.sin(i * 0.005), 0.005);
    pos[1] = mix(pos[1], distance, 0.005);
    pos[2] = mix(pos[2], distance * 2.5 * Math.cos(i * 0.005), 0.005);
    const heading = Math.atan2(pos[0], pos[2]);
    // A flag can face away from the world. Acquire the orbit heading
    // early enough to keep the changing terrain on screen.
    const turn = Math.max(
      Math.min(0.08, i * 0.002),
      ease(Math.min(1, i / MORPH_END)),
    );
    yaw = blendAngle(yaw, heading, turn);
    pitch = mix(pitch, 0.3, 0.005);
    path.push({ pos: pos.slice(), yaw, pitch });
  }
  // Pick one equivalent target angle for the entire approach. Re-selecting
  // the shortest arc each frame can reverse the camera half-way through.
  const middle = path[(ZOOM_START + FLIGHT_END) / 2].yaw;
  const landingYaw = blendAngle(middle, targetYaw, 1);

  return (time: number) => {
    const i = Math.min(Math.floor(time), FLIGHT_END - 1);
    const a = path[i],
      b = path[i + 1],
      k = time - i;
    const zoom = ease(
      Math.max(0, time - ZOOM_START) / (FLIGHT_END - ZOOM_START),
    );
    const heading = mix(mix(a.yaw, b.yaw, k), landingYaw, zoom);
    // Some exits are underneath the world. Track its centre during
    // the morph and return to the original pitch before the approach.
    const position = a.pos.map((n, j) => mix(n, b.pos[j], k));
    const focusIn = ease(Math.min(1, time / 90));
    const focusOut = ease(
      Math.max(0, Math.min(1, (time - MORPH_END) / (ZOOM_START - MORPH_END))),
    );
    const elevation = Math.atan2(
      position[1],
      Math.hypot(position[0], position[2]),
    );
    const orbitPitch = mix(
      mix(a.pitch, b.pitch, k),
      elevation,
      focusIn * (1 - focusOut),
    );
    const tilt = mix(orbitPitch, 0.3, zoom);
    const bank = start.roll * (1 - ease(Math.min(1, time / 150)));
    const sy = Math.sin(heading),
      cy = Math.cos(heading),
      sp = Math.sin(tilt),
      cp = Math.cos(tilt);
    const sr = Math.sin(bank),
      cr = Math.cos(bank);
    return {
      pos: position,
      dir: [sy * cp, sp, cy * cp],
      up: [cy * sr - sy * sp * cr, cp * cr, -sy * sr - cy * sp * cr],
      zoom,
    };
  };
}

export function morph(data: Float32Array, scene: Float32Array, time: number) {
  const t = ease(time / MORPH_END);
  // Keep the old radius for the shader's inside-surface fallback.
  data.set([999, 999, 999, scene[19]], 16);
  data.set([999, 999, 999], 20);
  for (const i of [24, 26]) {
    const angle = blendAngle(
      Math.atan2(scene[i], scene[i + 1]),
      Math.atan2(data[i], data[i + 1]),
      t,
    );
    data[i] = Math.sin(angle);
    data[i + 1] = Math.cos(angle);
  }
  for (let i = 28; i <= 34; i++) data[i] = mix(scene[i], data[i], t);
  data[35] = 1 / data[31] ** 16;
}
