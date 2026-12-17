import { defineConfig } from "vite";
import { readFileSync } from "node:fs";
import { releaseAssets } from "./scripts/release-assets.mjs";
export default defineConfig({
  base: "./",
  build: { target: "es2020" },
  plugins: [
    releaseAssets(),
    {
      name: "font-license",
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "Manrope-OFL.txt",
          source: readFileSync(
            "node_modules/@fontsource-variable/manrope/LICENSE",
          ),
        });
      },
    },
  ],
});
