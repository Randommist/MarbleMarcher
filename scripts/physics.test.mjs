import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const { instance } = await WebAssembly.instantiate(
  readFileSync(new URL("../public/physics.wasm", import.meta.url)),
);
const { advance, reset, memory } = instance.exports;
const address = advance(0, 0, 0);
const state = new Float32Array(memory.buffer, address, 52);

test("the browser can keep its view of the WASM state across movement and reset", () => {
  reset();
  advance(0, 0, 0);
  const start = state.slice();
  assert.ok(start[3] > 0);
  assert.equal(start[48], 0);
  assert.equal(advance(0.2, 0, -1), address);
  assert.ok(state[2] < start[2]);
  assert.ok(state.every(Number.isFinite));
  reset();
  assert.equal(advance(0, 0, 0), address);
  assert.deepEqual(state, start);
});

test("one second of input has the same result at different display refresh rates", () => {
  function run(fps) {
    reset();
    for (let i = 0; i < fps; ++i) advance(1 / fps, 0, -1);
    assert.equal(state[48], 1, `elapsed time at ${fps} Hz`);
    return state.slice();
  }
  const reference = run(60);
  for (const fps of [24, 30, 48, 90, 120, 144, 165, 240]) {
    assert.deepEqual(run(fps), reference, `state at ${fps} Hz`);
  }
});

const {
  campaign_load,
  campaign_advance,
  level_count,
  level_name,
  level_name_len,
} = instance.exports;
const marble = new Float32Array(memory.buffer, campaign_load(0), 40);

test("Jump The Crater can be finished by steering with W and A from the starting camera", () => {
  const forward = [-Math.sin(-2), -Math.cos(-2)];
  const left = [-Math.cos(-2), Math.sin(-2)];
  for (const fps of [24, 60, 120, 144]) {
    campaign_load(0);
    for (let i = 0; i < 9 * fps; i++) {
      const a = Number(i >= fps / 4 && i < fps);
      campaign_advance(
        1 / fps,
        forward[0] + a * left[0],
        forward[1] + a * left[1],
      );
      assert.equal(marble[22], 0);
    }
    assert.equal(marble[21], 1);
    assert.equal(marble[20], 476);
    const end = marble.slice(0, 3);
    campaign_advance(0.25, 1, 1);
    assert.deepEqual(marble.slice(0, 3), end);
    assert.equal(marble[20], 476);
  }
});

test("falling off the back of the crater resets position, velocity and timer", () => {
  campaign_load(0);
  campaign_advance(0, 0, 0);
  const start = marble.slice();
  for (let i = 0; i < 600 && !marble[22]; i++)
    campaign_advance(1 / 60, Math.sin(-2), Math.cos(-2));
  assert.equal(marble[22], 1);
  campaign_advance(0, 0, 0);
  assert.deepEqual(marble, start);
});

test("campaign levels share a stable WASM view and restart with original parameters", () => {
  assert.equal(level_count(), 24);
  assert.equal(campaign_load(24), 0);
  const names = new Set(),
    planets = [],
    moving = [];
  for (let i = 0; i < level_count(); i++) {
    assert.equal(campaign_load(i), marble.byteOffset);
    const name = new TextDecoder().decode(
      new Uint8Array(memory.buffer, level_name(i), level_name_len(i)),
    );
    assert.ok(name.length);
    names.add(name);
    const spawn = marble.slice();
    if (spawn[7] < 0) planets.push(i + 1);
    assert.ok(spawn[3] > 0 && spawn[29] > 0 && spawn[30] > spawn[5]);
    for (let n = 0; n < 10; n++) campaign_advance(1 / 60, 0, 0);
    assert.ok(marble.every(Number.isFinite), name);
    assert.equal(marble[20], 10, name);
    if (marble.slice(8, 16).some((v, j) => v !== spawn[j + 8]))
      moving.push(i + 1);
    campaign_load(i);
    assert.deepEqual(marble, spawn, name);
  }
  assert.equal(names.size, 24);
  assert.deepEqual(planets, [4, 15, 19]);
  assert.deepEqual(moving, [5, 8, 10, 12, 15, 17, 19]);
});

// Drive with ordinary analogue input. Steer towards the flag, compensating
// for momentum, and use the moving tangent plane on the three planets.
function drivePlanet(number, lead, offset = null) {
  campaign_load(number - 1);
  for (let frame = 0; frame < 2500; frame++) {
    let x = marble[4] - marble[0] - lead * marble[24];
    const y = marble[5] - marble[1] - lead * marble[25];
    let z = marble[6] - marble[2] - lead * marble[26];
    const [r, s, t] = marble.subarray(32, 35);
    const [u, v, w] = marble.subarray(36, 39);
    [x, z] = [
      x * r + y * s + z * t,
      x * (s * w - t * v) + y * (t * u - r * w) + z * (r * v - s * u),
    ];
    // A short launch at a fixed heading clears the initial obstacles.
    if (offset !== null && frame < 100) {
      const heading = marble[28] + offset;
      x = -Math.sin(heading);
      z = -Math.cos(heading);
    }
    const norm = Math.hypot(x, z) || 1;
    campaign_advance(1 / 60, x / norm, z / norm);
    assert.equal(marble[22], 0, "unexpected respawn on level " + number);
    if (marble[21]) return;
  }
  assert.fail("flag not reached on level " + number);
}

test("steering in the tangent plane reaches the flag on every planet", () => {
  drivePlanet(4, 0);
  drivePlanet(15, 0);
  drivePlanet(19, 20, -0.02);
});

// Recorded analogue inputs only, no snapshots or writes to WASM memory.
// Each heading runs for a fixed number of 60 Hz frames. Degrees start at
// +X and increase towards +Z. A null heading lets the marble coast.
const routes = JSON.parse(
  readFileSync(new URL("./campaign-inputs.json", import.meta.url), "utf8"),
);
const covered = [1, 4, 15, 19];
for (const { number, frames, headings } of routes) {
  covered.push(number);
  test("replay reaches the flag on campaign level " + number, () => {
    campaign_load(number - 1);
    for (const degrees of headings) {
      const angle = (degrees * Math.PI) / 180;
      const x = degrees === null ? 0 : Math.cos(angle);
      const z = degrees === null ? 0 : Math.sin(angle);
      for (let i = 0; i < frames; i++) {
        campaign_advance(1 / 60, x, z);
        assert.equal(marble[22], 0, "unexpected respawn");
        if (marble[21]) return;
      }
    }
    assert.fail("flag not reached");
  });
}
test("every level has a finish test", () => {
  assert.deepEqual(
    covered.sort((a, b) => a - b),
    Array.from({ length: level_count() }, (_, i) => i + 1),
  );
});
