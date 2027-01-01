import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { localPluginDescriptor } from "@vrata/room-plugin-sdk";
import { validateRoomPluginV2Artifact } from "@vrata/room-plugin-sdk/artifact";

const bytes = readFileSync("dist/plugin.vrata-plugin.json");
const { manifest } = JSON.parse(bytes);
const parts = ["bearing", "shaft"];
const policy = {
  roles: ["host", "member", "guest"], policyFingerprint: "trainer",
  scene: { version: "v1", contentHash: "a".repeat(64) },
  targets: [
    ...parts.map(id => ({ capability: "input.scene", hostResource: `node:${id}` })),
    ...parts.map(id => ({ capability: "view.scene", hostResource: `node:${id}`, property: "position" }))
  ]
};
const assignments = { bearing: 0, shaft: 1, moveBearing: 2, moveShaft: 3 };

test("the artifact preserves only the SDK trainer's local capabilities", () => {
  validateRoomPluginV2Artifact(bytes);
  const source = { ...manifest };
  delete source.clientSha256;
  assert.deepEqual(source, JSON.parse(readFileSync("manifest.json")));
  const example = JSON.parse(readFileSync(
    `${process.env.VRATA_PLATFORM}/packages/room-plugin-sdk/examples/local-trainer/manifest.json`));
  assert.equal(source.id, example.id);
  assert.equal(source.schemaVersion, 2);
  assert.equal(source.sdkApiVersion, 2);
  assert.deepEqual(source.capabilities, example.capabilities);
});

test("guest reads the local panel and picks parts without room operations", () => {
  const descriptor = localPluginDescriptor(manifest, policy, { assignments, readRoles: ["guest"] });
  assert.deepEqual(descriptor.readRoles, ["guest"]);
  assert.deepEqual(descriptor.operationRoles, {});
  assert.equal(descriptor.owner, "client");
  assert.deepEqual(descriptor.channels, []);
  assert.deepEqual(descriptor.catalogRefs, []);
  assert.deepEqual(descriptor.resources.map(r => [r.logicalName, r.hostResource, r.access, r.property]), [
    ["bearing", "node:bearing", "read", undefined],
    ["shaft", "node:shaft", "read", undefined],
    ["moveBearing", "node:bearing", "write", "position"],
    ["moveShaft", "node:shaft", "write", "position"]
  ]);
  assert.throws(() => localPluginDescriptor(manifest, policy, { assignments, readRoles: [] }),
    { code: "invalid_data" });
  assert.throws(() => localPluginDescriptor(manifest, policy, {
    assignments: { ...assignments, moveShaft: 1 }, readRoles: ["guest"]
  }), { code: "unsupported_version" });
});
