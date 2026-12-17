import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Progress } from "../src/records.ts";

const names = ["A", "B", "C", "D"];
const saved = new Map();
beforeEach(() => {
  saved.clear();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => saved.set(key, value),
    },
  });
});

test("records preserve the best time, migrate the crater and prevent jumping ahead", () => {
  saved.set("ballmarcher.crater.frames", "500");
  const p = new Progress(names);
  assert.equal(p.resume, 1);
  p.record(2, 1);
  p.record(0, 600);
  p.record(1, 300);
  p.record(1, 400);
  assert.deepEqual(p.best, [500, 300, null, null]);
  assert.equal(new Progress(names).resume, 2);
});

test("finishing all levels enables a new run and keeps every record", () => {
  const p = new Progress(names);
  names.forEach((_, index) => {
    assert.equal(p.lastOpen, index);
    p.record(index, 100 + index);
  });
  const restored = new Progress(names);
  assert.equal(restored.completed, names.length);
  assert.equal(restored.resume, 0);
  assert.equal(restored.lastOpen, names.length - 1);
  assert.deepEqual(restored.best, [100, 101, 102, 103]);
});
test("broken storage cannot unlock courses and session progress still works", () => {
  saved.set("marblemarcher.open.v1", "999");
  saved.set("marblemarcher.times.v1", "[");
  const p = new Progress(names);
  assert.equal(p.lastOpen, 0);
  localStorage.setItem = () => {
    throw Error("blocked");
  };
  p.record(0, 10);
  assert.equal(p.resume, 1);
});
