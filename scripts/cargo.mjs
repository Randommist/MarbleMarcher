import { existsSync } from "node:fs";
import { resolve, delimiter } from "node:path";
export const cargoEnv = { ...process.env };
if (existsSync(".tools/cargo/bin/cargo")) {
  cargoEnv.CARGO_HOME = resolve(".tools/cargo");
  cargoEnv.RUSTUP_HOME = resolve(".tools/rustup");
  cargoEnv.PATH = resolve(".tools/cargo/bin") + delimiter + cargoEnv.PATH;
}
