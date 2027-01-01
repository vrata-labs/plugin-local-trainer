/*! SPDX-License-Identifier: Apache-2.0 */
// Adapted from the Vrata SDK example: guest guidance and lifecycle cleanup.
import { messages } from "./messages.js";

// Positions in metres relative to the assembly jig. Each VM owns its own progress.
const parts = [
  { input: "bearing", output: "moveBearing", start: [-1.4, 0, 0] },
  { input: "shaft", output: "moveShaft", start: [1.4, 0, 0] }
];
let step = null;

function show(sdk, message) {
  return sdk.ui.set("guide", [
    { kind: "text", name: "progress", label: messages.progress(step, parts.length) },
    { kind: "text", name: "feedback", label: message },
    { kind: "button", name: "hint", label: messages.hint, input: "controls" },
    { kind: "button", name: "reset", label: messages.reset, input: "controls" }
  ]);
}

export async function init({ sdk }) {
  for (const part of parts) await sdk.scene.set(part.output, "position", part.start);
  step = 0;
  return show(sdk, messages.start);
}

export function dispose() {
  // The host releases the panel and restores the original node transforms.
  step = null;
}

export async function onEvent(event, context) {
  if (step === null) return;
  const { sdk } = context;
  const next = parts[step];
  if (event.type === "ui.action" && event.input === "controls") {
    if (event.name === "reset") return init(context);
    if (event.name === "hint") return show(sdk, next ? messages[next.input] : messages.complete);
  }
  if (event.type !== "scene.pick" || !next) return;
  if (event.input !== next.input) return show(sdk, messages.wrong);
  await sdk.scene.set(next.output, "position", [0, 0, 0]);
  step++;
  return show(sdk, step === parts.length ? messages.complete : messages.next);
}
