import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import pkg from "../package.json" with { type: "json" };

// All CLI entry points import this module before testing import.meta.main.
if (process.versions.node.split(".")[0] !== "22" || typeof import.meta.main !== "boolean") {
  throw new Error(`Expected Node.js ${pkg.engines.node}, got ${process.version}`);
}

const archive = pkg.dependencies["@vrata/room-plugin-sdk"].slice("file:".length);

export function verifySdk(path = archive) {
  const bytes = readFileSync(path);
  if (createHash("sha256").update(bytes).digest("hex") !== pkg.sdkSha256) {
    throw new Error("SDK SHA-256 mismatch");
  }
  return bytes;
}

if (import.meta.main) {
  const bytes = verifySdk(process.env.VRATA_SDK_TGZ);
  if (process.env.VRATA_SDK_TGZ) {
    mkdirSync(dirname(archive), { recursive: true });
    writeFileSync(archive, bytes);
  }
}
