import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { localPluginDescriptor } from "@vrata/room-plugin-sdk";
import { validateRoomPluginV2Artifact } from "@vrata/room-plugin-sdk/artifact";
import { verifySdk } from "../scripts/sdk.mjs";
import { checkHistory } from "../scripts/release.mjs";

const bytes = readFileSync("dist/plugin.vrata-plugin.json");

test("installation instructions identify the packaged version and SHA-256", () => {
  const { artifactSha256 } = validateRoomPluginV2Artifact(bytes);
  const { manifest } = JSON.parse(bytes);
  const readme = readFileSync("README.md", "utf8");
  assert.ok(readme.includes(`Для версии ${manifest.version} SHA-256: \`${artifactSha256}\``),
    "Update the version and checksum in README.md before distributing the package");
});

test("release history allows new versions but rejects replacement and removal", () => {
  const previous = { "1.0.0": "a".repeat(64) };
  const next = { "1.1.0": "b".repeat(64) };
  checkHistory(previous, { ...previous, ...next });
  assert.throws(() => checkHistory(previous, next), /Immutable release/);
  assert.throws(() => checkHistory(previous, { "1.0.0": next["1.1.0"] }), /Immutable release/);
});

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

test("the packaged client guides two assemblies and stops handling input on dispose", async () => {
  const { client, manifest } = JSON.parse(bytes);
  assert.equal(manifest.id, "local.trainer");
  assert.equal(client, readFileSync("dist/client.mjs", "utf8"));
  const { init, onEvent, dispose } = await import("../dist/client.mjs");
  const { resources } = localPluginDescriptor(manifest, {
    roles: ["guest"], policyFingerprint: "local",
    scene: { version: "1", contentHash: "a".repeat(64) },
    targets: [
      { capability: "input.scene", hostResource: "Bearing" },
      { capability: "input.scene", hostResource: "Shaft" },
      { capability: "view.scene", hostResource: "Bearing", property: "position" },
      { capability: "view.scene", hostResource: "Shaft", property: "position" }
    ]
  }, { readRoles: ["guest"], assignments: { bearing: 0, shaft: 1, moveBearing: 2, moveShaft: 3 } });
  const positions = { Bearing: [-1.4, 0, 0], Shaft: [1.4, 0, 0] };
  let guide;
  let writes = 0;
  const sdk = {
    scene: { set(name, property, value) {
      const target = resources.find(r => r.logicalName === name && r.access === "write");
      assert.equal(property, target.property);
      positions[target.hostResource] = [...value];
      writes++;
    } },
    ui: { set(name, controls) {
      assert.equal(name, "guide");
      guide = Object.fromEntries(controls.map(control => [control.name, control]));
      writes++;
    } }
  };
  function click(name) {
    const button = guide[name];
    assert.equal(button.kind, "button");
    assert.equal(button.input, "controls");
    return onEvent({ sdkApiVersion: 2, type: "ui.action", panel: "guide", name,
      input: button.input, token: "click", value: null }, { sdk });
  }
  function pickAt(x) {
    const hits = resources.filter(r => r.access === "read" && positions[r.hostResource][0] === x);
    assert.equal(hits.length, 1, "the next part must be selectable at its own centre");
    return onEvent({ sdkApiVersion: 2, type: "scene.pick", input: hits[0].logicalName }, { sdk });
  }
  function check(step, bearing, shaft, initial = false) {
    assert.deepEqual(positions, { Bearing: [bearing, 0, 0], Shaft: [shaft, 0, 0] });
    if (initial) {
      assert.equal(guide.progress.label, "0 из 2: выберите подшипник. 1 из 2: выберите вал.");
    } else {
      assert.equal(guide.progress.label, `Установлено деталей: ${step} из 2`);
    }
  }

  await init({ sdk });
  for (let round = 0; round < 2; round++) {
    if (round) await click("reset");
    check(0, -1.4, 1.4, true);
    await click("hint");
    check(0, -1.4, 1.4);
    assert.match(guide.feedback.label, /подшипник слева/);
    await pickAt(-1.4);
    check(1, 0, 1.4);
    await click("hint");
    check(1, 0, 1.4);
    assert.match(guide.feedback.label, /вал справа/);
    await pickAt(1.4);
    check(2, 0, 0);
    assert.match(guide.feedback.label, /собран/);
    // Both centres now coincide. Neither pick should trigger another move or panel update.
    const completed = writes;
    for (const input of ["bearing", "shaft"]) {
      await onEvent({ sdkApiVersion: 2, type: "scene.pick", input }, { sdk });
    }
    assert.equal(writes, completed);
  }
  const beforeDispose = writes;
  await dispose({ sdk });
  await click("reset");
  await click("hint");
  assert.equal(writes, beforeDispose);
});
