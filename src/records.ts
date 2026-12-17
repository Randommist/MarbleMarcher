const accessKey = "marblemarcher.open.v1";
const key = "marblemarcher.times.v1";
const legacyKey = "ballmarcher.crater.frames";

// Times are whole 60 Hz simulation frames.
export class Progress {
  readonly best: (number | null)[];
  private unlocked = 0;
  readonly names: string[];
  constructor(names: string[]) {
    this.names = names;
    let saved: unknown = [];
    let legacy = 0;
    try {
      const access = Number(localStorage.getItem(accessKey));
      if (Number.isInteger(access) && access >= 0 && access < names.length)
        this.unlocked = access;
      saved = JSON.parse(localStorage.getItem(key) ?? "[]");
      legacy = Number(localStorage.getItem(legacyKey));
    } catch {
      /* Storage can be unavailable in an iframe. */
    }
    this.best = names.map((_, i) => {
      const t = Array.isArray(saved) ? saved[i] : null;
      if (Number.isSafeInteger(t) && t > 0) return t;
      return i === 0 && Number.isSafeInteger(legacy) && legacy > 0
        ? legacy
        : null;
    });
    this.unlocked = Math.max(
      this.unlocked,
      Math.min(
        names.length - 1,
        this.best.map((t) => t !== null).lastIndexOf(true) + 1,
      ),
    );
  }
  get completed() {
    return this.best.filter((t) => t !== null).length;
  }
  get lastOpen() {
    return this.unlocked;
  }
  get resume() {
    if (this.best[this.unlocked] === null) return this.unlocked;
    return Math.max(0, this.best.indexOf(null));
  }
  private open(index: number) {
    this.unlocked = Math.min(index, this.names.length - 1);
    try {
      localStorage.setItem(accessKey, String(this.unlocked));
    } catch {
      /* session only */
    }
  }
  record(index: number, frames: number) {
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index > this.unlocked ||
      !Number.isSafeInteger(frames) ||
      frames <= 0
    )
      return;
    this.best[index] = Math.min(this.best[index] ?? Infinity, frames);
    if (index === this.unlocked) this.open(index + 1);
    try {
      localStorage.setItem(key, JSON.stringify(this.best));
    } catch {
      /* session only */
    }
  }
}
