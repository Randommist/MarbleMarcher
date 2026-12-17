import { t } from "./language";
// The stage captures every pointer. Only the pointer that began on the
// movement side drives the stick, even if the fingers later cross.
export function createTouchControls() {
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "#toggle, #home, #level-picker",
  )) {
    enableSecondFingerTap(button);
  }
  const base = document.getElementById("stick")!;
  const knob = base.firstElementChild as HTMLElement;
  const option = document.getElementById("floating-stick")!;
  const key = "marblemarcher.floatingStick.v1";
  let floating = true;
  try {
    floating = localStorage.getItem(key) !== "false";
  } catch {
    /* storage is optional */
  }
  let owner: number | undefined;
  let originX = 0,
    originY = 0,
    radius = 0;
  const axes = { x: 0, y: 0 };

  function reset() {
    if (owner === undefined) return;
    owner = undefined;
    axes.x = axes.y = 0;
    knob.style.transform = "";
    base.classList.remove("active");
  }

  function syncMode() {
    reset();
    base.classList.toggle("floating", floating);
    option.setAttribute("aria-checked", String(floating));
    document.getElementById("move-hint")!.textContent = floating
      ? t("Веди пальцем слева")
      : t("Джойстик слева");
  }
  syncMode();
  option.onclick = () => {
    floating = !floating;
    syncMode();
    try {
      localStorage.setItem(key, String(floating));
    } catch {
      /* session only */
    }
  };

  // Use the primary input on launch, then follow the player on hybrid devices.
  const body = document.body;
  const coarse = matchMedia("(pointer: coarse)");
  option.hidden = navigator.maxTouchPoints === 0 && !coarse.matches;
  function input(touch: boolean) {
    if (touch) option.hidden = false;
    if (owner === undefined) body.classList.toggle("touch", touch);
  }
  input(
    coarse.matches ||
      (navigator.maxTouchPoints > 0 && !matchMedia("(pointer: fine)").matches),
  );
  window.addEventListener(
    "pointerdown",
    (e) => input(e.pointerType === "touch"),
    true,
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (!e.repeat && /^(Key[WASD]|Arrow|Enter)/.test(e.code)) input(false);
    },
    true,
  );

  function move(e: PointerEvent) {
    if (e.pointerId !== owner) return false;
    const dx = e.clientX - originX,
      dy = e.clientY - originY;
    const length = Math.max(radius, Math.hypot(dx, dy));
    axes.x = dx / length;
    axes.y = dy / length;
    knob.style.transform = `translate(${axes.x * radius}px,${axes.y * radius}px)`;
    return true;
  }
  function begin(e: PointerEvent) {
    if (e.pointerType !== "touch" || owner !== undefined) return false;
    if (floating) {
      if (e.clientX >= innerWidth / 2) return false;
      originX = e.clientX;
      originY = e.clientY;
      base.style.setProperty("--x", originX + "px");
      base.style.setProperty("--y", originY + "px");
    } else {
      const rect = base.getBoundingClientRect();
      originX = rect.left + rect.width / 2;
      originY = rect.top + rect.height / 2;
      if (
        Math.hypot(e.clientX - originX, e.clientY - originY) >
        rect.width / 2 + 16
      )
        return false;
    }
    owner = e.pointerId;
    base.classList.add("active");
    radius = Math.max(1, base.clientWidth * 0.34);
    return move(e);
  }
  return {
    axes,
    begin,
    move,
    reset,
    end(id: number) {
      if (id === owner) reset();
    },
  };
}

// A browser can omit the compatibility click while another finger is moving.
// Own just these multi-touch taps and leave normal button clicks to the browser.
function enableSecondFingerTap(button: HTMLButtonElement) {
  let tap: Touch | undefined;
  button.addEventListener(
    "touchstart",
    (e) => {
      tap = undefined;
      if (e.touches.length < 2 || e.targetTouches.length !== 1) return;
      e.preventDefault();
      tap = e.changedTouches[0];
    },
    { passive: false },
  );
  button.addEventListener("touchcancel", () => {
    tap = undefined;
  });
  button.addEventListener("touchend", (e) => {
    const start = tap;
    tap = undefined;
    if (!start) return;
    const point = Array.from(e.changedTouches).find(
      (t) => t.identifier === start.identifier,
    );
    if (
      !point ||
      Math.hypot(point.clientX - start.clientX, point.clientY - start.clientY) >
        10
    )
      return;
    if (
      button.contains(document.elementFromPoint(point.clientX, point.clientY))
    )
      button.click();
  });
}
