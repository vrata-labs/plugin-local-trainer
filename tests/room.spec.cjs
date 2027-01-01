// Run in the disposable platform layout prepared by scripts/check-room.sh.
const { readFileSync } = require("node:fs");
const { test, expect } = require("playwright/test");
const { startRoomPluginFixture, enableLocalPlugins, enterPluginRoom } = require("./tests/e2e/room-plugin-fixture");
const { prepareAssemblyRoom } = require("./tests/e2e/plugin-apps-scene");
const { assignTrainerParts, pickTrainerPart } = require("./tests/e2e/plugin-apps-local");
const { uploadThroughUi, act } = require("./tests/e2e/plugin-author-ui");
const { privateHttp, pluginPath, bearer, assertDenied } = require("./tests/e2e/plugin-author-scenarios");
const { withCleanup } = require("./tests/e2e/test-cleanup");
const { completeGuestEntry } = require("./tests/e2e/guest-entry");

test.use({ actionTimeout: 15000 });

async function observe(_, page) {
  await page.addInitScript(() => {
    const tools = window.__THREE_DEVTOOLS__ = new EventTarget();
    tools.addEventListener("observe", ({ detail: scene }) => {
      if (!scene.isScene) return;
      window.assembly = () => {
        const jig = scene.getObjectByName("Jig");
        return [jig, jig?.getObjectByName("Bearing"), jig?.getObjectByName("Shaft")]
          .map(node => node?.position.toArray());
      };
      window.radialClearance = (shaftScale = 1) => {
        const jig = scene.getObjectByName("Jig");
        jig.updateWorldMatrix(true, true);
        const inverse = jig.matrixWorld.clone().invert();
        function vertices(name) {
          const part = jig.getObjectByName(name);
          const points = part.geometry.attributes.position;
          const toJig = inverse.clone().multiply(part.matrixWorld);
          return Array.from({ length: points.count }, (_, i) =>
            part.position.clone().fromBufferAttribute(points, i).applyMatrix4(toJig));
        }
        // The entire shaft lies inside the disk enclosing its projected vertices.
        const shaft = Math.max(...vertices("Shaft").map(p => Math.hypot(p.x, p.y))) * shaftScale;
        const points = vertices("Bearing");
        const index = jig.getObjectByName("Bearing").geometry.index;
        const at = i => points[index ? index.getX(i) : i];
        let bore = Infinity;
        for (let i = 0; i < (index?.count ?? points.length); i += 3) {
          const triangle = [at(i), at(i + 1), at(i + 2)];
          const sides = [];
          for (let j = 0; j < 3; j++) {
            const a = triangle[j], b = triangle[(j + 1) % 3];
            const dx = b.x - a.x, dy = b.y - a.y;
            const length2 = dx * dx + dy * dy;
            const t = length2 ? Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / length2)) : 0;
            bore = Math.min(bore, Math.hypot(a.x + t * dx, a.y + t * dy));
            sides.push(a.x * b.y - a.y * b.x);
          }
          // A projected face containing the axis also closes the bore.
          if (sides.every(s => s > 0) || sides.every(s => s < 0)) return -shaft;
        }
        return bore - shaft;
      };
    });
  });
}

async function positions(page, bearing = -1.4, shaft = 1.4) {
  await expect.poll(() => page.evaluate(() => window.assembly?.()), { timeout: 30000 })
    .toEqual([[0, 1.6, 0], [bearing, 0, 0], [shaft, 0, 0]]);
}

test("ordinary room: guest access, independent assembly, re-entry and disable", async ({ browser }) => {
  const bytes = readFileSync("plugin.vrata-plugin.json");
  const { manifest: { id, version } } = JSON.parse(bytes);
  console.log("Starting platform fixture");
  const fixture = await startRoomPluginFixture(2);
  const cleanup = [() => fixture.close()];
  await withCleanup(async () => {
    await enableLocalPlugins(fixture.schema);
    console.log("Preparing assembly room");
    const room = await prepareAssemblyRoom(fixture, "assembly", cleanup);
    async function enter(role, name) {
      console.log("Entering room:", name);
      const actor = await enterPluginRoom(browser, fixture, room, role, name, observe);
      cleanup.unshift(() => actor.context.close());
      if (role === "guest") {
        expect(actor.session.role).toBe("guest");
        await expect(actor.page.locator("#room-plugin-panels")).toContainText("0 из 2", { timeout: 30000 });
        await positions(actor.page);
      }
      return actor;
    }
    const { page: host } = await enter("host", "Instructor");
    await uploadThroughUi(host, { pluginId: id, version, bytes });
    const entry = host.locator(`.room-plugin-author-entry[data-plugin-id="${id}"]`);
    await entry.locator('[data-read-role="guest"]').check();
    await assignTrainerParts(entry);
    await entry.locator('[data-role="approval"]').check();
    await act(host, entry, "enable", "Behavior enabled");
    console.log("Enabled trainer");

    const first = await enter("guest", "One");
    const second = await enter("guest", "Two");
    for (const [path, method, body] of [
      ["packages", "GET"], ["packages", "POST", bytes], [`bindings/${id}`, "PUT", {}]
    ]) {
      assertDenied(await privateHttp(fixture.origin, pluginPath(room, path), method,
        bearer(first.session.token), body), 403, "plugin_author_forbidden");
    }
    await pickTrainerPart(first.page, "bearing");
    await positions(first.page, 0);
    await pickTrainerPart(first.page, "shaft");
    await positions(first.page, 0, 0);
    expect(await first.page.evaluate(() => window.radialClearance())).toBeGreaterThan(0);
    // At 0.2598 m the shaft clears the vertices but crosses the inner facets.
    expect(await first.page.evaluate(() => window.radialClearance(0.2598 / 0.25))).toBeLessThan(0);
    await expect(first.page.locator("#room-plugin-panels")).toContainText("Если на оправке 2 из 2, редуктор собран");
    await positions(second.page);
    await first.page.reload();
    console.log("Re-entering room");
    await completeGuestEntry(first.page, "One");
    await expect(first.page.locator("#room-plugin-panels")).toContainText("0 из 2", { timeout: 30000 });
    await positions(first.page);
    await pickTrainerPart(first.page, "bearing");
    await positions(first.page, 0);
    await act(host, entry, "disable", "Behavior disabled");
    console.log("Disabled trainer");
    for (const { page } of [first, second]) {
      await expect(page.locator("#room-plugin-panels")).not.toContainText("0 из 2", { timeout: 30000 });
      await positions(page);
    }
  }, () => cleanup);
});
