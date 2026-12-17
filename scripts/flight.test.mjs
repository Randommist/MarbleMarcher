import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createFlight, morph, MORPH_END, FLIGHT_END } from "../src/flight.ts";

const {
  instance: { exports: physics },
} = await WebAssembly.instantiate(
  readFileSync(new URL("../public/physics.wasm", import.meta.url)),
);
function level(index) {
  const address = physics.campaign_load(index);
  return new Float32Array(physics.memory.buffer, address, 40).slice();
}
function close(a, b, tolerance = 1e-5) {
  assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);
}
const dot = (a, b) => a.reduce((n, v, i) => n + v * b[i], 0);
const spawnView = (yaw) => [
  Math.sin(yaw) * Math.cos(0.3),
  Math.sin(0.3),
  Math.cos(yaw) * Math.cos(0.3),
];

test("the exit view keeps its position, heading and inverted planet up, even between ticks", () => {
  const scene = new Float32Array(40);
  scene.set([0, -2.4, -0.2], 4);
  scene.set([0, -2.4, 0.8], 8);
  scene.set([0, -1, 0], 36);
  const sample = createFlight(scene, 3.3, 0.5);
  const start = sample(0);
  assert.deepEqual(start.pos, Array.from(scene.slice(4, 7)));
  close(start.dir[2], -1);
  close(start.up[1], -1);
  const mid = sample(30.5);
  mid.pos.forEach((v, j) =>
    close(v, (sample(30).pos[j] + sample(31).pos[j]) / 2),
  );
  close(dot(mid.up, mid.dir), 0);
  assert.ok(sample(MORPH_END).up[1] > 0);
});

test("all campaign flights frame the morph, cross angle boundaries smoothly and land at the spawn heading", () => {
  for (let i = 0; i < physics.level_count(); i++) {
    const a = level(i),
      b = level((i + 1) % physics.level_count());
    const scene = new Float32Array(40);
    scene.set([a[4], a[5] + a[7] * a[3] * 6.5, a[6] - a[3] * 22.75], 4);
    scene.set([scene[4], scene[5], scene[6] + 1], 8);
    scene.set([0, a[7], 0], 36);
    const sample = createFlight(scene, b[29], b[28]);
    let previous = sample(0);
    for (let t = 1; t <= FLIGHT_END; t++) {
      const view = sample(t);
      close(Math.hypot(...view.dir), 1);
      close(dot(view.up, view.dir), 0);
      assert.ok(
        dot(view.dir, previous.dir) > 0.97,
        `camera jump after level ${i + 1}, tick ${t}`,
      );
      if (t >= 100 && t <= MORPH_END)
        assert.ok(
          dot(view.dir, view.pos) / Math.hypot(...view.pos) > 0.98,
          `missed centre after level ${i + 1}, tick ${t}`,
        );
      previous = view;
    }
    close(previous.zoom, 1);
    close(dot(previous.dir, spawnView(b[28])), 1);
  }
});

test("the fractional transform keeps the old radius, hides objects and interpolates scale and colour", () => {
  const a = level(0),
    b = level(1);
  const scene = new Float32Array(40),
    data = new Float32Array(40);
  scene.set(a.subarray(0, 20), 16);
  for (const t of [0, 0.5, 1]) {
    data.set(b.subarray(0, 20), 16);
    morph(data, scene, MORPH_END * t);
    assert.equal(data[16], 999);
    assert.equal(data[20], 999);
    assert.equal(data[19], a[3]);
    for (let j = 12; j <= 18; j++)
      close(data[16 + j], a[j] * (1 - t) + b[j] * t);
    close(data[35] * data[31] ** 16, 1);
    for (const j of [24, 26]) close(Math.hypot(data[j], data[j + 1]), 1);
  }
});
