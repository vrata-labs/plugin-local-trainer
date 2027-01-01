import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateRoomPluginV2Artifact } from "@vrata/room-plugin-sdk/artifact";
import pkg from "../package.json" with { type: "json" };
import manifest from "../manifest.json" with { type: "json" };
import releases from "../releases.json" with { type: "json" };
import { verifySdk } from "./sdk.mjs";

export function checkHistory(previous, current) {
  for (const [version, hash] of Object.entries(previous)) {
    assert.equal(current[version], hash, `Immutable release ${version}: use a new version`);
  }
}

function cleanBuild() {
  const dir = mkdtempSync(join(tmpdir(), "trainer-"));
  try {
    const archive = pkg.dependencies["@vrata/room-plugin-sdk"].slice("file:".length);
    for (const path of ["package.json", "package-lock.json", "manifest.json", "src",
      "scripts/build.mjs", "scripts/sdk.mjs", archive]) {
      cpSync(path, join(dir, path), { recursive: true });
    }
    verifySdk(join(dir, archive));
    const options = { cwd: dir, stdio: "inherit" };
    execFileSync("npm", ["ci", "--offline", "--ignore-scripts"], options);
    execFileSync(process.execPath, ["scripts/build.mjs"], options);
    const bytes = readFileSync(join(dir, "dist/plugin.vrata-plugin.json"));
    const hash = createHash("sha256").update(bytes).digest("hex");
    validateRoomPluginV2Artifact(bytes, releases[pkg.version]);
    const { clientSha256, ...source } = JSON.parse(bytes).manifest;
    assert.deepEqual(source, manifest);
    assert.deepEqual(JSON.parse(bytes), {
      client: readFileSync(join(dir, "dist/client.mjs"), "utf8"),
      manifest: { ...manifest, clientSha256 }
    });
    return hash;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const base = process.env.RELEASE_BASE || "HEAD";
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
  if (git("ls-tree", base, "--", "releases.json")) {
    checkHistory(JSON.parse(git("show", `${base}:releases.json`)), releases);
  }
  assert.equal(manifest.id, "local.trainer");
  assert.equal(manifest.version, pkg.version);
  assert.match(releases[pkg.version], /^[a-f0-9]{64}$/);
  const hash = cleanBuild();
  assert.equal(cleanBuild(), hash, "Non-reproducible package");
  assert.equal(hash, releases[pkg.version]);
  console.log(`${manifest.id} ${pkg.version} SHA-256 ${hash}`);
}
