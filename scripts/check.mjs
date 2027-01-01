import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { build } from "./build.mjs";

await build();
const tests = readdirSync("tests")
  .filter(name => name.endsWith(".test.mjs") && name !== "pair.test.mjs")
  .map(name => `tests/${name}`);
if (!tests.length) throw new Error("No behavior tests found");
execFileSync(process.execPath, ["--test", ...tests], { stdio: "inherit" });
