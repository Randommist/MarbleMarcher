import { copyFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { cargoEnv as env } from "./cargo.mjs";
const test = process.argv.includes("--test");
const args = test
  ? ["test"]
  : ["build", "--release", "--target", "wasm32-unknown-unknown"];
const result = spawnSync("cargo", args, {
  env,
  cwd: "physics",
  stdio: "inherit",
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(1);
if (!test)
  copyFileSync(
    "physics/target/wasm32-unknown-unknown/release/marblemarcher.wasm",
    "public/physics.wasm",
  );
