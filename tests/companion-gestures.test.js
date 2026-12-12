import { test } from "node:test";
import assert from "node:assert/strict";
import { CompanionGestures } from "../docs/src/components/companion-gestures.js";

test("three deliberate near/far passes trigger puzzlement, boundary jitter does not", () => {
  const gestures = new CompanionGestures();
  const passes = [12, 27, 24, 58, 12, 60, 25, 30, 60];
  assert.deepEqual(passes.map((x, i) => gestures.sample(x, 0, i * 100)),
    [null, null, null, null, null, null, null, null, "puzzled"]);
  for (const x of passes) assert.equal(gestures.sample(x, 0, 1000), null);
});

test("old visits expire and a new scene clears incomplete gestures", () => {
  const gestures = new CompanionGestures();
  for (const time of [0, 300, 4000, 4300]) {
    gestures.sample(0, 0, time);
    assert.equal(gestures.sample(65, 0, time + 50), null);
  }
  gestures.reset();
  gestures.sample(0, 0, 4600);
  assert.equal(gestures.sample(65, 0, 4650), null);
});

// Use a small radius as well: a robot in the phone header has little space above it.
function arc(gestures, from, to, start, radius = 18) {
  const reactions = [];
  const steps = Math.round(Math.abs(to - from) * 24);
  for (let i = 0; i <= steps; i++) {
    const angle = 2 * Math.PI * (from + (to - from) * i / steps);
    const mood = gestures.sample(radius * Math.cos(angle), radius * Math.sin(angle), start + i * 16);
    if (mood) reactions.push(mood);
  }
  return reactions;
}

test("three continuous circles in either direction trigger dizziness exactly once", () => {
  for (const direction of [-1, 1]) {
    assert.deepEqual(arc(new CompanionGestures(), 0, direction * 3, 0), ["dizzy"]);
  }
});

test("three strokes across the visor are distinct from jitter, separate taps and circles", () => {
  const g = new CompanionGestures();
  for (const x of [-14, 14, -14]) assert.equal(g.sample(x, 1, 200), null);
  assert.equal(g.sample(14, 1, 400), "nestle");
  g.reset();
  for (let i = 0; i < 12; i++) {
    assert.equal(g.sample(i % 2 ? 4 : -4, 0, i * 50), null);
    g.endStroke();
    assert.equal(g.sample(i % 2 ? 15 : -15, 0, i * 50), null);
    g.endStroke();
  }
});

test("backtracking, pauses, leaving the radius or lifting a finger do not complete a third circle", () => {
  for (const interrupt of ["reverse", "pause", "centre", "far", "lift"]) {
    const gestures = new CompanionGestures();
    assert.deepEqual(arc(gestures, 0, 2, 0), []);
    if (interrupt === "centre") gestures.sample(0, 0, 780);
    if (interrupt === "far") gestures.sample(150, 0, 780);
    if (interrupt === "lift") gestures.endStroke();
    assert.deepEqual(arc(gestures, 2, interrupt === "reverse" ? 1 : 3, interrupt === "pause" ? 2000 : 800), []);
  }
});
