import { test } from "node:test";
import assert from "node:assert/strict";
import { tricks, refillProgramme, wordTrick, deskPastime } from "../docs/src/components/companion-repertoire.js";
import { makeSeededRng } from "../docs/src/services/random.js";
import * as i18n from "../docs/src/services/i18n.js";

test("the theatre exhausts its repertoire and never repeats at the programme boundary", () => {
  const rng = makeSeededRng(33);
  let last;
  for (let i = 0; i < 80; i++) {
    const deck = refillProgramme(last, rng);
    assert.notEqual(deck.at(-1), last);
    assert.deepEqual(deck.slice().sort(), Object.keys(tricks).sort());
    last = deck[0];
  }
});

test("a prop can recall the noun after feedback, never its homonymous verb", () => {
  assert.equal(wordTrick({ word: "rain", type: "verb" }), null);
  assert.equal(wordTrick({ word: "constructor", type: "noun" }), null);
  for (const word of Object.keys(tricks)) {
    assert.equal(wordTrick({ word, type: "noun" }), word);
    assert.notEqual(tricks[word][0], tricks[word][3]);
    for (const lang of i18n.availableLangs()) {
      i18n.setLang(lang);
      assert.notEqual(i18n.t(`companion.acts.${word}`), `companion.acts.${word}`);
    }
  }
});

test("desk jobs follow the page and local hour, interleaved with three different hobbies", () => {
  for (const [hour, expected] of [[5, "moon"], [6, "cup"], [11, "cup"], [12, "plane"], [20, "plane"], [21, "moon"]]) {
    assert.equal(deskPastime("dashboard", hour, 0)[0], expected);
  }
  const pages = ["dictionary", "stats", "settings", "learn", "repeat", "quiz", "onboarding"];
  assert.equal(new Set(pages.map(page => deskPastime(page, 12, 0)[0])).size, pages.length);
  assert.deepEqual([1, 3, 5, 7].map(turn => deskPastime("stats", 12, turn)[0]), ["cloth", "cookie", "bubble", "cloth"]);
});
