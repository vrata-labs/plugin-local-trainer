import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import test from "node:test";
import { localPluginDescriptor, ROOM_PLUGIN_LIMITS } from "@vrata/room-plugin-sdk";

const runtime = resolve(process.env.VRATA_PLATFORM, "apps/runtime-web");
const require = createRequire(`${runtime}/package.json`);
const { Group } = require("three");
const { PluginSceneAdapter } = await import(`${runtime}/dist/plugins/scene-adapter.js`);
const { PluginVm } = await import(`${runtime}/dist/plugins/vm.js`);
const { createPluginQuickJS } = await import(`${runtime}/dist/plugins/quickjs-module.js`);
const wasm = readFileSync(require.resolve("@jitl/quickjs-wasmfile-release-sync/wasm"));
const module = await createPluginQuickJS(await WebAssembly.compile(wasm));
PluginVm.warmup(module);
const { client, manifest } = JSON.parse(readFileSync("dist/plugin.vrata-plugin.json"));
const pin = { manifestSha256: "a".repeat(64), assetSha256: "b".repeat(64) };
const nodes = ["Bearing", "Shaft"].map(node => ({
  id: node.toLowerCase(), node, actions: ["pick"], properties: { position: "m" }
}));
const { resources } = localPluginDescriptor(manifest, {
  roles: ["guest"], policyFingerprint: "local",
  scene: { version: "1", contentHash: pin.assetSha256 },
  targets: [
    ...nodes.map(({ id }) => ({ capability: "input.scene", hostResource: `node:${id}` })),
    ...nodes.map(({ id }) => ({ capability: "view.scene", hostResource: `node:${id}`, property: "position" }))
  ]
}, { readRoles: ["guest"], assignments: { bearing: 0, shaft: 1, moveBearing: 2, moveShaft: 3 } });

function scene(names = ["Bearing", "Shaft"]) {
  const root = new Group();
  for (const name of names) {
    const part = new Group();
    part.name = name;
    part.position.x = name === "Bearing" ? -1.4 : 1.4;
    root.add(part);
  }
  return { root, adapter: new PluginSceneAdapter(root, nodes, [], pin) };
}

test("scene rejects missing or ambiguous nodes and changed hashes", () => {
  const invalid = { code: "invalid-runtime-config" };
  assert.throws(() => scene(["Bearing"]), invalid);
  assert.throws(() => scene(["Bearing", "Shaft", "Bearing"]), invalid);
  const { adapter } = scene();
  for (const key of Object.keys(pin)) {
    assert.throws(() => adapter.bind({ ...pin, resources, [key]: "c".repeat(64) },
      new AbortController().signal, () => true, assert.fail), invalid);
  }
  adapter.dispose();
});

function guest(t) {
  const { root, adapter } = scene();
  let vm, controller, binding, guide, calls = 0;
  function settle(turn, discard = false) {
    while (turn.lifecycle === "pending") {
      assert.ok(turn.requests.length);
      const replies = turn.requests.map(({ operation, payload, requestId }) => {
        calls++;
        if (operation === "scene.set") assert.ok(binding.set(payload));
        else {
          assert.equal(operation, "ui.set");
          assert.equal(payload.panel, "guide");
          guide = Object.fromEntries(payload.controls.map(control => [control.name, control]));
        }
        return { sdkApiVersion: 1, requestId, ok: true, result: null };
      });
      turn = vm.respond(JSON.stringify(replies));
    }
    if (discard) binding.discardPending();
    adapter.draw();
  }
  function start() {
    controller = new AbortController();
    binding = adapter.bind({ ...pin, resources }, controller.signal, () => true, assert.fail);
    binding.activate();
    vm = new PluginVm(module, { approvedCapabilities: [] });
    settle(vm.init(client, {}, 2, Date.now() + 4000, true, { pick: true, write: true }));
  }
  function stop() {
    vm.close();
    controller.abort();
    guide = undefined;
  }
  t.after(() => { stop(); adapter.dispose(); });
  start();
  return {
    get calls() { return calls; },
    restart() { settle(vm.dispose()); stop(); start(); },
    act(name, { discard = false } = {}) {
      const action = guide[name]
        ? { type: "ui.action", panel: "guide", input: guide[name].input, name, token: "click", value: null }
        : { type: "scene.pick", input: name };
      const turn = vm.event(JSON.stringify({ sdkApiVersion: 2, ...action }));
      const firstWrites = turn.requests.filter(r => r.operation === "scene.set").map(r => r.payload.name);
      settle(turn, discard);
      return firstWrites;
    },
    check(step, feedback, tips = false) {
      assert.deepEqual(root.children.map(node => node.position.toArray()),
        [[step ? 0 : -1.4, 0, 0], [step === 2 ? 0 : 1.4, 0, 0]]);
      if (tips) {
        assert.match(guide.progress.label, /0 из 2: нажмите на подшипник слева.*1 из 2: нажмите на вал справа/);
      } else {
        assert.equal(guide.progress.label, "0 из 2: выберите подшипник. 1 из 2: выберите вал.");
      }
      assert.match(guide.feedback.label, /Если на оправке 2 из 2, редуктор собран!.*Собрать заново/);
      if (feedback) assert.match(guide.feedback.label, feedback);
    }
  };
}

test("shaft selection restores a discarded bearing in the same turn", t => {
  const user = guest(t);
  user.act("bearing", { discard: true });
  user.check(0);
  assert.deepEqual(user.act("shaft").sort(), ["moveBearing", "moveShaft"]);
  user.check(2);
});

test("reset after picking a bearing on a discarded full reset clears both parts", t => {
  const user = guest(t);
  user.act("bearing");
  user.act("shaft");
  user.act("reset", { discard: true });
  user.check(2);
  user.act("bearing");
  user.act("reset");
  user.check(0);
});

test("guide explains how to recover a discarded shaft move even after a repeated pick", t => {
  const user = guest(t);
  user.act("bearing");
  user.act("shaft", { discard: true });
  const recovery = /Если деталь не сдвинулась, нажмите «Собрать заново»/;
  user.check(1, recovery);
  user.act("shaft");
  user.act("hint");
  user.check(1, recovery, true);
  user.act("reset");
  user.check(0, recovery, true);
  user.act("bearing");
  user.act("shaft");
  user.check(2, recovery, true);
});

test("token renewal can discard a move or reset before draw without preventing recovery", t => {
  const user = guest(t);
  user.act("bearing", { discard: true });
  user.check(0);
  user.act("reset");
  user.act("bearing");
  user.act("shaft", { discard: true });
  user.check(1);
  user.act("reset");
  user.check(0);
});

test("full reset retry and immediate reassembly fit one QuickJS window", t => {
  const user = guest(t);
  user.act("bearing");
  user.act("shaft");
  user.act("reset", { discard: true });
  user.check(2);
  user.act("retry");
  user.check(0);
  user.act("bearing");
  user.check(1);
  user.act("shaft");
  user.check(2);
  assert.ok(user.calls <= ROOM_PLUGIN_LIMITS.requestsPerSecond);
});

test("a discarded partial reset can be repaired before a new assembly", t => {
  const user = guest(t);
  user.act("bearing");
  user.act("reset", { discard: true });
  user.check(1);
  user.act("retry");
  user.check(0);
  user.act("bearing");
  user.check(1);
  user.act("shaft");
  user.check(2);
});

test("two assemblies and reset fit one QuickJS window without affecting a second guest", t => {
  const other = guest(t);
  const start = performance.now();
  const first = guest(t);
  for (let round = 0; round < 2; round++) {
    if (round) {
      first.act("reset");
      first.check(0);
      const afterReset = first.calls;
      first.act("reset");
      first.act("reset");
      assert.equal(first.calls, afterReset);
    }
    first.check(0);
    first.act("bearing");
    first.check(1);
    first.act("shaft");
    first.check(2, /собран/);
    other.check(0);
  }
  assert.ok(performance.now() - start < 1000);
  assert.ok(first.calls <= ROOM_PLUGIN_LIMITS.requestsPerSecond);
  first.restart();
  first.check(0);
  first.act("hint");
  first.check(0, /Вал первым/, true);
  other.check(0);
});

for (const trigger of ["hint", "shaft"]) {
  test(`starting with ${trigger} allows a reset and immediate second assembly`, t => {
    const user = guest(t);
    user.act(trigger);
    user.check(0, /Вал первым установить нельзя/, true);
    user.act("bearing");
    user.check(1, /Вал первым/, true);
    user.act("shaft");
    user.check(2, /2 из 2, редуктор собран/, true);
    user.act("reset");
    user.check(0, /Вал первым/, true);
    user.act("bearing");
    user.act("shaft");
    user.check(2, /собран/, true);
    assert.ok(user.calls <= ROOM_PLUGIN_LIMITS.requestsPerSecond);
  });
}

test("wrong order, duplicate picks and partial reset keep transforms and guide in sync", t => {
  const user = guest(t);
  user.act("shaft");
  user.check(0, /Вал первым установить нельзя/, true);
  user.act("bearing");
  const afterBearing = user.calls;
  user.act("bearing");
  assert.equal(user.calls, afterBearing);
  user.check(1, /Вал первым/, true);
  user.act("hint");
  assert.equal(user.calls, afterBearing);
  user.check(1, /Вал первым/, true);
  user.act("reset");
  user.check(0, /Вал первым/, true);
  const calls = user.calls;
  user.act("reset");
  assert.equal(user.calls, calls);
  user.act("bearing");
  user.check(1, /Вал первым/, true);
  user.act("shaft");
  user.check(2, /2 из 2, редуктор собран/, true);
  user.act("reset");
  user.check(0, /Вал первым/, true);
  user.act("bearing");
  user.check(1, /Вал первым/, true);
  assert.ok(user.calls <= ROOM_PLUGIN_LIMITS.requestsPerSecond);
});
