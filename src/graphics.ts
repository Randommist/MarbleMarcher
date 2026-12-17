export type AntiAlias = "off" | "fxaa" | "ssaa2" | "ssaa4";
export type Tier = "low" | "medium" | "high" | "ultra";
export type Graphics = {
  detail: Tier;
  shadows: Exclude<Tier, "ultra">;
  aa: AntiAlias;
  scale: number;
  auto: boolean;
};

export const presets: Record<Tier, Graphics> = {
  low: { detail: "low", shadows: "low", aa: "off", scale: 60, auto: true },
  medium: {
    detail: "medium",
    shadows: "medium",
    aa: "fxaa",
    scale: 80,
    auto: true,
  },
  high: { detail: "high", shadows: "high", aa: "fxaa", scale: 100, auto: true },
  ultra: {
    detail: "ultra",
    shadows: "high",
    aa: "ssaa2",
    scale: 100,
    auto: false,
  },
};
const tiers = Object.keys(presets) as Tier[];
export function matchingPreset(value: Graphics) {
  return tiers.find((t) => {
    const p = presets[t];
    return (
      p.detail === value.detail &&
      p.shadows === value.shadows &&
      p.aa === value.aa &&
      p.auto === value.auto &&
      p.scale === value.scale
    );
  });
}

// Store the requested limit. Dynamic resolution is temporary and device-dependent.
const key = "marblemarcher.graphics.v1";
export function readGraphics(): Graphics {
  try {
    const g = JSON.parse(localStorage.getItem(key) ?? "null");
    if (
      g &&
      tiers.includes(g.detail) &&
      Object.keys(shadowLimits).includes(g.shadows) &&
      ["off", "fxaa", "ssaa2", "ssaa4"].includes(g.aa) &&
      typeof g.auto === "boolean" &&
      Number.isInteger(g.scale) &&
      g.scale >= 20 &&
      g.scale <= 100 &&
      g.scale % 5 === 0
    )
      return {
        detail: g.detail,
        shadows: g.shadows,
        aa: g.aa,
        scale: g.scale,
        auto: g.auto,
      };
  } catch {
    /* Local storage is optional in embedded games. */
  }
  return { ...presets.high };
}
export function saveGraphics(graphics: Graphics) {
  try {
    localStorage.setItem(key, JSON.stringify(graphics));
  } catch {
    /* session only */
  }
}

export function nextScale(current: number, max: number, fps: number) {
  const target =
    fps < 28
      ? Math.round((current * Math.max(0.65, Math.sqrt(fps / 33))) / 5) * 5
      : current + 5;
  return Math.min(max, Math.max(20, target));
}

// Zero skips terrain shadows and keeps the analytic ball shadow.
const shadowLimits = { low: 0, medium: 80, high: 1000 };
// Negative secondary limits trace only refraction, with the absolute step budget.
const campaignLimits = {
  low: [110, -40, 2.4],
  medium: [250, 128, 1],
  high: [1000, 1000, 1],
  ultra: [1000, 1000, 0.5],
};
const bridgeLimits = {
  low: [2, 44, 22],
  medium: [3, 64, 34],
  high: [4, 88, 52],
  ultra: [5, 120, 80],
};

export function detailUniforms(g: Graphics, campaign: boolean) {
  if (!campaign) return bridgeLimits[g.detail];
  const [primary, secondary, epsilon] = campaignLimits[g.detail];
  return [primary, secondary, shadowLimits[g.shadows], epsilon];
}
