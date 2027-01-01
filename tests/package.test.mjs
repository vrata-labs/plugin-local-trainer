import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { validateRoomPluginV2Artifact } from "@vrata/room-plugin-sdk/artifact";
import { verifySdk } from "../scripts/sdk.mjs";

const bytes = readFileSync("dist/plugin.vrata-plugin.json");

test("SDK archive must match the pinned digest, including cached inputs", () => {
  assert.throws(() => verifySdk("manifest.json"), /SDK SHA-256 mismatch/);
});

test("reject modified client bytes and modified package metadata", () => {
  const { artifactSha256 } = validateRoomPluginV2Artifact(bytes);
  const edited = JSON.parse(bytes);
  edited.client += "\n";
  assert.throws(() => validateRoomPluginV2Artifact(JSON.stringify(edited)),
    { code: "entry_checksum_mismatch" });

  const renamed = JSON.parse(bytes);
  renamed.manifest.displayName += "!";
  assert.throws(() => validateRoomPluginV2Artifact(JSON.stringify(renamed), artifactSha256),
    { code: "artifact_checksum_mismatch" });
});

test("reject an unsupported manifest schema", () => {
  const edited = JSON.parse(bytes);
  edited.manifest.schemaVersion = 99;
  assert.throws(() => validateRoomPluginV2Artifact(JSON.stringify(edited)),
    { code: "unsupported_schema_version" });
});

test("the packaged client fits the bearing before the shaft", async () => {
  const { client, manifest } = JSON.parse(bytes);
  assert.equal(manifest.id, "local.trainer");
  assert.equal(client, readFileSync("dist/client.mjs", "utf8"));
  const { init, onEvent } = await import("../dist/client.mjs");
  const moves = [];
  const sdk = {
    scene: { set: (...args) => { moves.push(args); } },
    ui: { set: name => assert.equal(name, "guide") }
  };
  await init({ sdk });
  await onEvent({ type: "scene.pick", input: "bearing" }, { sdk });
  await onEvent({ type: "scene.pick", input: "shaft" }, { sdk });
  assert.deepEqual(moves, [
    ["moveBearing", "position", [-1.4, 0, 0]],
    ["moveShaft", "position", [1.4, 0, 0]],
    ["moveBearing", "position", [0, 0, 0]],
    ["moveShaft", "position", [0, 0, 0]]
  ]);
});
