import { before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import "fake-indexeddb/auto";
import db from "../docs/src/services/db.js";
import { setLang } from "../docs/src/services/i18n.js";
import { set } from "../docs/src/services/settings.js";

let arcade;
before(async () => {
  const { window } = new JSDOM("<body></body>", { url: "http://localhost/" });
  Object.assign(globalThis, { window, document: window.document, localStorage: window.localStorage,
    HTMLElement: window.HTMLElement, customElements: window.customElements });
  await import("../docs/src/components/companion-arcade.js");
  setLang("en");
});
beforeEach(() => {
  localStorage.clear();
  arcade = document.createElement("companion-arcade");
  document.body.replaceChildren(arcade);
});

function click(key) {
  const button = arcade.querySelector(`[data-key="${key}"]`);
  assert.ok(button && !button.disabled, `missing playable control ${key}`);
  button.click();
}

test("echo lets the player peek, recover from a miss and finish at their own pace", () => {
  click("echo");
  const arrows = [...arcade.querySelectorAll(".pocket-cues lew-icon")].slice(1).map(el => el.getAttribute("name"));
  click("cover");
  assert.equal(arcade.querySelectorAll(".pocket-cues lew-icon").length, 1);
  click("uncover"); click("cover");
  click(arrows[0] === "arrowLeft" ? "arrowRight" : "arrowLeft");
  for (const arrow of arrows) click(arrow);
  assert.ok(arcade.querySelector("[data-key=again]"));
  click("home");
  assert.equal(document.activeElement.dataset.key, "echo");
});

test("all starting lamp patterns are solvable with the neighbour rule", () => {
  for (let initial = 1; initial < 7; initial++) {
    click("lamps");
    arcade.lights = initial;
    const masks = [3, 7, 6];
    const solution = Array.from({ length: 8 }, (_, steps) => steps).find(steps =>
      masks.reduce((state, mask, i) => steps & (1 << i) ? state ^ mask : state, initial) === 7);
    assert.notEqual(solution, undefined);
    masks.forEach((_, i) => { if (solution & (1 << i)) click(i); });
    assert.ok(arcade.querySelector("[data-key=again]"));
    click("home");
  }
});

test("memory pockets keep an unmatched pair face up until explicitly closed", () => {
  click("pairs");
  click(0);
  click(arcade.tiles.findIndex(name => name !== arcade.tiles[0]));
  assert.equal(arcade.querySelectorAll(".pocket-games button:disabled").length, 6);
  click("turn");
  for (const symbol of new Set(arcade.tiles)) {
    arcade.tiles.forEach((name, i) => { if (name === symbol) click(i); });
  }
  assert.ok(arcade.querySelector("[data-key=again]"));
});

test("word games repair an actual postcard and address its envelope in the selected translation language", async () => {
  set("translationLang", "ua");
  await db.words.put({ id: 0, word: "post office", translations: { ru: "почта", ua: "пошта" } });
  localStorage.setItem("lew.companionPostcards", JSON.stringify([{ day: "2026-03-08", id: 0 }]));
  await arcade.wordRound("repair");
  assert.equal(arcade.clue.replace("▢", arcade.solution), "post office");
  assert.match(arcade.textContent, /пошта/);
  click(arcade.choices.indexOf(arcade.solution));
  assert.ok(arcade.querySelector("[data-key=again]"));
  await arcade.wordRound("post");
  assert.equal(arcade.solution, "пошта");
  assert.equal(new Set(arcade.choices).size, 2);
  click(arcade.choices.indexOf("пошта"));
  assert.ok(arcade.querySelector("[data-key=again]"));
  assert.equal(await db.progress.count(), 0);
  assert.equal(await db.stats.count(), 0);
});

test("a pending postcard lookup cannot replace the next game or remount a closed one", async () => {
  localStorage.setItem("lew.companionPostcards", JSON.stringify([{ day: "2026-03-08", id: 0 }]));
  const first = arcade.wordRound("post");
  click("mirror");
  await first;
  assert.equal(arcade.game, "mirror");
  const flip = { arrowLeft: "arrowRight", arrowRight: "arrowLeft", arrowUp: "arrowUp", arrowDown: "arrowDown" };
  for (let i = 0; i < 3; i++) click(flip[arcade.querySelector(".pocket-cues lew-icon:last-of-type").getAttribute("name")]);
  assert.ok(arcade.querySelector("[data-key=again]"));
  const second = arcade.wordRound("repair");
  arcade.remove();
  await second;
  assert.equal(arcade.game, "mirror");
});
