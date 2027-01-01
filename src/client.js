/*! SPDX-License-Identifier: Apache-2.0 */
// Adapted from the Vrata SDK example: guest guidance and lifecycle cleanup.
import { messages } from "./messages.js";

// Positions in metres relative to the assembly jig. Each VM owns its own progress.
const parts = [
  { input: "bearing", output: "moveBearing", start: [-1.4, 0, 0] },
  { input: "shaft", output: "moveShaft", start: [1.4, 0, 0] }
];
let step = null;
let displayed = null;

async function show(sdk, key) {
  if (key === displayed) return;
  const progress = key === "start" ? messages.steps :
    key === "tips" ? messages.tipsSteps : messages.progress(step, parts.length);
  await sdk.ui.set("guide", [
    { kind: "text", name: "progress", label: progress },
    { kind: "text", name: "feedback", label: messages[key] },
    { kind: "button", name: "hint", label: messages.hint, input: "controls" },
    { kind: "button", name: "reset", label: messages.reset, input: "controls" }
  ]);
  displayed = key;
}

async function reset(sdk) {
  // The scene already supplies the starting transforms on a fresh binding.
  for (let i = 0; i < (step ?? 0); i++) {
    const part = parts[i];
    await sdk.scene.set(part.output, "position", part.start);
  }
  step = 0;
  return show(sdk, "start");
}

export function init({ sdk }) {
  displayed = null;
  return reset(sdk);
}

export function dispose() {
  // The host releases the panel and restores the original node transforms.
  step = null;
  displayed = null;
}

export async function onEvent(event, context) {
  if (step === null) return;
  const { sdk } = context;
  const next = parts[step];
  if (event.type === "ui.action" && event.input === "controls") {
    if (event.name === "reset") return reset(sdk);
    if (event.name === "hint" && next) return show(sdk, "tips");
  }
  if (event.type !== "scene.pick" || !next) return;
  if (event.input !== next.input) {
    if (step === 0 && event.input === "shaft" && displayed !== "tips") return show(sdk, "wrong");
    return;
  }
  await sdk.scene.set(next.output, "position", [0, 0, 0]);
  step++;
  // The detailed guide covers all three positions until reset, saving two UI writes.
  if (displayed === "tips") return;
  if (step === parts.length) return show(sdk, "complete");
  // The initial guide covers both picks. Clear the wrong-order warning.
  if (displayed !== "start") return show(sdk, "next");
}
