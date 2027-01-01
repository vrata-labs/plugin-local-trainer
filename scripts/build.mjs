import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { verifySdk } from "./sdk.mjs";
import { requestsPerSecond } from "../src/limits.js";

const client = "dist/client.mjs";
const artifact = "dist/plugin.vrata-plugin.json";

function cli(...args) {
  const output = execFileSync("node_modules/.bin/vrata-room-plugin", args, {
    encoding: "utf8", stdio: ["ignore", "pipe", "inherit"]
  });
  console.log(output.trim());
  return JSON.parse(output);
}

export async function build() {
  verifySdk();
  const { ROOM_PLUGIN_LIMITS } = await import("@vrata/room-plugin-sdk");
  if (ROOM_PLUGIN_LIMITS.requestsPerSecond !== requestsPerSecond) {
    throw new Error("SDK request limit changed; review the trainer request budget");
  }
  const { validateRoomPluginV2Artifact } = await import("@vrata/room-plugin-sdk/artifact");
  mkdirSync("dist", { recursive: true });
  cli("bundle", "--client", "src/client.js", "--client-out", client, "--root", "src");
  const packed = cli("pack", "--manifest", "manifest.json", "--client", client, "--out", artifact);
  cli("validate", artifact);
  validateRoomPluginV2Artifact(readFileSync(artifact), packed.artifactSha256);
}

if (import.meta.main) await build();
