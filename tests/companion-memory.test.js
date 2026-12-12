import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { rememberLesson, postcards, waterGarden } from "../docs/src/services/companion-memory.js";

beforeEach(() => {
  const values = new Map();
  globalThis.localStorage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
});

const recalled = id => ({ correct: true, word: { id } });

test("the shared garden counts watering days, never taps or missed days", () => {
  assert.deepEqual(waterGarden("2026-03-01"), { plant: "seed", watered: true });
  assert.deepEqual(waterGarden("2026-03-01"), { plant: "seed", watered: false });
  assert.deepEqual(waterGarden("2026-02-28"), { plant: "seed", watered: false });
  assert.equal(waterGarden("2026-09-11").plant, "sprout");
  assert.equal(waterGarden("2026-09-12").plant, "bud");
  assert.equal(waterGarden("2026-09-13").plant, "flower");
  assert.equal(waterGarden("2027-01-01").plant, "flower");
  localStorage.setItem("lew.companionGarden", '{"plant":"invalid"}');
  assert.equal(waterGarden().plant, "seed");
  assert.deepEqual(postcards(), []);
});

test("postcards require recall and preserve the first shared word of the day, including ID zero", () => {
  const day = "2026-12-01";
  assert.equal(rememberLesson([{ ...recalled(0), studied: true }, { ...recalled(1), skipped: true }, { ...recalled(2), correct: false }], day), null);
  assert.deepEqual(postcards(), []);
  assert.equal(rememberLesson([recalled(0)], day).id, 0);
  assert.equal(rememberLesson([recalled(1)], day), null);
  assert.equal(rememberLesson([recalled(0), recalled(1)], "2026-12-09").id, 1);
  assert.deepEqual(postcards(), [{ day, id: 0 }, { day: "2026-12-09", id: 1 }]);
});

test("only seven study days are retained; malformed local data never becomes a lookup", () => {
  localStorage.setItem("lew.companionPostcards", JSON.stringify([null, {}, { day: "?", id: 1 }]));
  assert.deepEqual(postcards(), []);
  for (let i = 1; i <= 8; i++) rememberLesson([recalled(i)], `2026-12-0${i}`);
  assert.deepEqual(postcards().map(card => card.id), [2, 3, 4, 5, 6, 7, 8]);
});
