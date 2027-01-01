/*! SPDX-License-Identifier: Apache-2.0 */
// Adapted from the Vrata SDK example: guest guidance and lifecycle cleanup.
import { messages } from "./messages.js";

// Positions in metres relative to the assembly jig. Each VM owns its own progress.
const parts = [
  { input: "bearing", output: "moveBearing", start: [-1.4, 0, 0] },
  { input: "shaft", output: "moveShaft", start: [1.4, 0, 0] }
];
// scene.set acknowledges a request, not the frame. Track requests only.
let requested = null;
// A discarded reset can leave any previously selected part on the jig.
let touched = 0;
let afterFullRetry = false;
let displayed = null;

async function show(sdk, key) {
  if (key === displayed) return;
  const progress = key === "start" ? messages.steps : messages.tipsSteps;
  await sdk.ui.set("guide", [
    { kind: "text", name: "progress", label: progress },
    { kind: "text", name: "feedback", label: messages[key] },
    { kind: "button", name: "hint", label: messages.hint, input: "controls" },
    { kind: "button", name: "reset", label: messages.reset, input: "controls" },
    { kind: "button", name: "retry", label: messages.retry, input: "controls" }
  ]);
  displayed = key;
}

async function reset(sdk, retry) {
  const count = retry ? parts.length : touched;
  await Promise.all(parts.slice(0, count).map(part =>
    sdk.scene.set(part.output, "position", part.start)));
  afterFullRetry = retry && touched === parts.length;
  requested = 0;
}

async function assemble(sdk, count) {
  // After a full retry only two writes remain for the next assembly.
  const selection = afterFullRetry ? [parts[count - 1]] : parts.slice(0, count);
  await Promise.all(selection.map(part => sdk.scene.set(part.output, "position", [0, 0, 0])));
  requested = count;
  touched = Math.max(touched, count);
}

export async function init({ sdk }) {
  displayed = null;
  requested = 0;
  touched = 0;
  afterFullRetry = false;
  return show(sdk, "start");
}

export function dispose() {
  // The host releases the panel and restores the original node transforms.
  requested = null;
  displayed = null;
}

export async function onEvent(event, context) {
  if (requested === null) return;
  const { sdk } = context;
  const next = parts[requested];
  if (event.type === "ui.action" && event.input === "controls") {
    if (event.name === "reset" && requested) return reset(sdk, false);
    if (event.name === "retry") return reset(sdk, true);
    if (event.name === "hint") return show(sdk, "tips");
  }
  if (event.type !== "scene.pick" || !next) return;
  if (event.input !== next.input) {
    if (requested === 0 && event.input === "shaft") return show(sdk, "tips");
    return;
  }
  return assemble(sdk, requested + 1);
}
