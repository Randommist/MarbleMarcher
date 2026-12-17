// The optional screen saver uses the original animated demo from Scene.cpp.
// Copyright (C) 2018 CodeParade. GPL-2.0-or-later.
export function screenSaver(d: Float32Array, seconds: number) {
  const frame = seconds * 60,
    t = -2 + frame * 0.002;
  const x = Math.sin(t),
    z = Math.cos(t);
  const a = 2 + 0.5 * Math.cos(frame * 0.0021),
    b = Math.PI + 0.5 * Math.cos(frame * 0.000287);
  d.set(
    [
      0,
      0,
      x * 10,
      3,
      z * 10,
      0,
      x * 10 - x * Math.cos(0.25),
      3 - Math.sin(0.25),
      z * 10 - z * Math.cos(0.25),
      0,
    ],
    2,
  );
  d.set(
    [
      999,
      999,
      999,
      0.035,
      999,
      999,
      999,
      1,
      Math.sin(a),
      Math.cos(a),
      Math.sin(b),
      Math.cos(b),
      -4 + 0.5 * Math.sin(frame * 0.00161),
      -1 + 0.1 * Math.sin(frame * 0.00123),
      -1 + 0.1 * Math.cos(frame * 0.00137),
      1.6,
      -0.2,
      -0.1,
      -0.6,
      1 / 1.6 ** 16,
      0,
      1,
      0,
      9,
    ],
    16,
  );
}

export function menuNavigation(
  effect: (click: boolean) => void,
  music: () => void,
) {
  const groups = document.querySelectorAll<HTMLElement>(".choices");
  for (const group of groups) {
    const items = Array.from(group.querySelectorAll("button"));
    const select = (item: HTMLButtonElement) => {
      for (const other of items)
        other.classList.toggle("selected", item === other);
    };
    select(items[0]);
    for (const item of items) {
      item.onpointerenter = () => select(item);
      item.onfocus = () => select(item);
    }
  }
  document.addEventListener("pointerover", (e) => {
    const el = e.target;
    if (
      el instanceof HTMLElement &&
      el.matches("button:enabled") &&
      (!(e.relatedTarget instanceof Node) || !el.contains(e.relatedTarget))
    )
      effect(false);
  });
  document.addEventListener(
    "click",
    (e) => {
      if (e.target instanceof Element && e.target.closest("button:enabled"))
        effect(true);
    },
    true,
  );
  // Wait until the action has run. Starting a level directly should
  // request only that level's music, even on the first gesture.
  document.addEventListener("click", music);
  document.addEventListener("keydown", (event) => {
    if (!["KeyW", "Enter", "Space"].includes(event.code)) music();
  });
  return (e: KeyboardEvent, group: HTMLElement) => {
    const items = Array.from(
      group.querySelectorAll<HTMLButtonElement>("button:enabled"),
    );
    if (!items.length) return;
    let i = items.findIndex((item) => item.classList.contains("selected"));
    if (e.code === "ArrowUp" || e.code === "ArrowDown") {
      e.preventDefault();
      i = (i + (e.code === "ArrowUp" ? -1 : 1) + items.length) % items.length;
      items[i].focus();
      effect(false);
    } else if (e.code === "Enter" || e.code === "Space") {
      if (e.target instanceof HTMLButtonElement && !group.contains(e.target))
        return;
      e.preventDefault();
      if (!e.repeat) items[Math.max(0, i)].click();
    }
  };
}
