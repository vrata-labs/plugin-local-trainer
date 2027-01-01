#!/usr/bin/env bash
set -euo pipefail
: "${VRATA_PLATFORM:?Set the absolute path to the built platform}"
: "${VRATA_TEST_POSTGRES_URL:?Use a disposable local PostgreSQL database}"
node -e 'const url = new URL(process.env.VRATA_TEST_POSTGRES_URL);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.search)
    throw new Error("Expected a local PostgreSQL URL without overrides")'
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp tests/room.spec.cjs dist/plugin.vrata-plugin.json "$work/"
ln -s "$VRATA_PLATFORM"/{apps,packages,node_modules,tests} "$work/"
mkdir "$work/tools"
cp "$VRATA_PLATFORM"/tools/{fetch-reference-template-fixtures,seed-staging-template-fixtures}.mjs "$work/tools/"
cp -r "$VRATA_PLATFORM/.reference-scene-assets" "$work/"
cd "$work"
export SCENE_BUNDLE_LOCAL_UPLOAD_ROOT="$work/scenes"
env -i HOME="$HOME" PATH="$PATH" SCENE_BUNDLE_LOCAL_UPLOAD_ROOT="$SCENE_BUNDLE_LOCAL_UPLOAD_ROOT" \
  VRATA_TEST_POSTGRES_URL="$VRATA_TEST_POSTGRES_URL" \
  node_modules/.bin/playwright test room.spec.cjs --timeout=180000 --reporter=list
