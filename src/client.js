/*! SPDX-License-Identifier: Apache-2.0 */
// Adapted from the Vrata SDK example: guest guidance and lifecycle cleanup.
import { messages } from "./messages.js";
import { requestsPerSecond } from "./limits.js";

// Positions in metres relative to the assembly jig. Each VM owns its own progress.
const parts = [
  { input: "bearing", output: "moveBearing", start: [-1.4, 0, 0] },
  { input: "shaft", output: "moveShaft", start: [1.4, 0, 0] }
];
// scene.set acknowledges a request, not the frame. Track requests only.
let requested = null;
// A discarded reset can leave any previously selected part on the jig.
let touched = 0;
let writes = [];
let lastSample;
let displayed = null;

// Local QuickJS exposes only wall time. Ignore backwards steps and discount
// the largest gap per write: one forward clock adjustment cannot refill the
// bridge early. A long idle gap alone therefore cannot prove expiry.
function sample() {
  const now = Date.now();
  const gap = Math.max(0, now - lastSample);
  lastSample = now;
  writes = writes.filter(write => {
    write.elapsed += gap;
    write.largest = Math.max(write.largest, gap);
    return write.elapsed - write.largest <= 1000;
  });
  return requestsPerSecond - writes.length;
}

// Timestamp acknowledged batches conservatively, after the bridge charged them.
function record(count) {
  sample();
  for (let i = 0; i < count; i++) writes.push({ elapsed: 0, largest: 0 });
}

async function show(sdk, key) {
  if (key === displayed || !sample()) return;
  const progress = key === "start" ? messages.steps : messages.tipsSteps;
  await sdk.ui.set("guide", [
    { kind: "text", name: "progress", label: progress },
    { kind: "text", name: "feedback", label: messages[key] },
    { kind: "button", name: "hint", label: messages.hint, input: "controls" },
    { kind: "button", name: "reset", label: messages.reset, input: "controls" },
    { kind: "button", name: "retry", label: messages.retry, input: "controls" }
  ]);
  record(1);
  displayed = key;
}

async function reset(sdk) {
  const count = touched;
  if (!count || sample() < count) return;
  await Promise.all(parts.slice(0, count).map(part =>
    sdk.scene.set(part.output, "position", part.start)));
  record(count);
  requested = 0;
}

async function assemble(sdk, count) {
  // Never send the shaft alone, even if the bearing request was acknowledged.
  if (sample() < count) return;
  const selection = parts.slice(0, count);
  await Promise.all(selection.map(part => sdk.scene.set(part.output, "position", [0, 0, 0])));
  record(selection.length);
  requested = count;
  touched = Math.max(touched, count);
}

export async function init({ sdk }) {
  displayed = null;
  requested = 0;
  touched = 0;
  writes = [];
  lastSample = Date.now();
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
    if (event.name === "retry" || (event.name === "reset" && requested)) return reset(sdk);
    if (event.name === "hint") return show(sdk, "tips");
  }
  if (event.type !== "scene.pick" || !next) return;
  if (event.input !== next.input) {
    if (requested === 0 && event.input === "shaft") return show(sdk, "tips");
    return;
  }
  return assemble(sdk, requested + 1);
}
