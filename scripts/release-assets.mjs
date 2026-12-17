import woff2 from "wawoff2";
import { readFileSync, writeFileSync, mkdirSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";

const fonts = ["Inconsolata-Bold", "Orbitron-Bold"];
const fontCache = ".tools/release-fonts";
// Keep originals available for dev and the source archive. Vite hashes
// the generated WOFF2 files like other dependencies referenced by CSS.
export function releaseAssets() {
  return {
    name: "release-assets",
    apply: "build",
    enforce: "pre",
    async buildStart() {
      mkdirSync(fontCache, { recursive: true });
      for (const name of fonts) {
        const original = readFileSync("public/marble/" + name + ".ttf");
        const packed = await woff2.compress(original);
        writeFileSync(join(fontCache, name + ".woff2"), packed);
      }
    },
    transform(code, id) {
      if (id !== resolve("src/style.css")) return;
      for (const name of fonts)
        code = code.replace(
          "/marble/" + name + ".ttf",
          "../" + fontCache + "/" + name + ".woff2",
        );
      return { code, map: null };
    },
    writeBundle({ dir }) {
      if (!dir || resolve(dir) !== resolve("dist"))
        throw Error("Unexpected build directory");
      const assets = join(dir, "marble");
      for (const name of fonts) unlinkSync(join(assets, name + ".ttf"));
    },
  };
}
