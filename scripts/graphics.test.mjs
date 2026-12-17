import test from "node:test";
import assert from "node:assert/strict";
import {
  presets,
  matchingPreset,
  detailUniforms,
  readGraphics,
  saveGraphics,
  nextScale,
} from "../src/graphics.ts";

test("quality tiers are distinct and custom changes leave preset defaults intact", () => {
  for (const [name, g] of Object.entries(presets))
    assert.equal(matchingPreset({ ...g }), name);
  for (const change of [
    { aa: "ssaa4" },
    { auto: false },
    { shadows: "low" },
    { detail: "ultra" },
    { scale: 95 },
  ]) {
    assert.equal(matchingPreset({ ...presets.high, ...change }), undefined);
  }
  assert.equal(presets.high.aa, "fxaa");
  assert.equal(presets.ultra.aa, "ssaa2");
});

test("campaign shadows, ray detail and the bridges renderer have independent limits", () => {
  assert.deepEqual(detailUniforms(presets.high, true), [1000, 1000, 1000, 1]);
  assert.deepEqual(
    detailUniforms({ ...presets.ultra, shadows: "low" }, true),
    [1000, 1000, 0, 0.5],
  );
  assert.deepEqual(detailUniforms(presets.low, true), [110, -40, 0, 2.4]);
  assert.deepEqual(
    detailUniforms({ ...presets.low, shadows: "medium" }, true),
    [110, -40, 80, 2.4],
  );
  assert.deepEqual(detailUniforms(presets.medium, true), [250, 128, 80, 1]);
  assert.deepEqual(detailUniforms(presets.medium, false), [3, 64, 34]);
});
test("adaptive scale stays between the minimum and the configured cap", () => {
  assert.equal(nextScale(100, 100, 10), 65);
  assert.equal(nextScale(20, 80, 3), 20);
  assert.equal(nextScale(75, 80, 60), 80);
  assert.equal(nextScale(80, 80, 60), 80);
});

test("restore a custom profile, fall back to high for invalid settings or blocked storage", () => {
  const store = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k) => store.get(k),
      setItem: (k, v) => store.set(k, v),
    },
  });
  const custom = { ...presets.medium, aa: "ssaa4", scale: 75, auto: false };
  saveGraphics(custom);
  assert.deepEqual(readGraphics(), custom);
  for (const bad of [
    { scale: 0 },
    { scale: 105 },
    { scale: 33 },
    { aa: "typo" },
    { detail: "typo" },
    { shadows: "ultra" },
    { auto: "true" },
  ]) {
    saveGraphics({ ...custom, ...bad });
    assert.deepEqual(readGraphics(), presets.high);
  }
  localStorage.getItem = () => "{";
  assert.deepEqual(readGraphics(), presets.high);
  localStorage.getItem = localStorage.setItem = () => {
    throw Error("blocked");
  };
  saveGraphics(custom);
  assert.deepEqual(readGraphics(), presets.high);
});
