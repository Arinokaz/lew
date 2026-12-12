import { test } from "node:test";
import assert from "node:assert/strict";
import { orbitFor, floatingDock, menuFootprint, findPerch, chooseDestination, chooseJump } from "../docs/src/components/companion-layout.js";
import { ACTIONS, quickActions } from "../docs/src/components/companion-actions.js";

test("a landing must fit the open menu, including focus rings", () => {
  const row = { left: 0, right: 100, top: 0, bottom: 92 };
  assert.ok(findPerch(row, [], orbitFor(2)));
  assert.equal(findPerch({ ...row, right: 96 }, [], orbitFor(2)), null);
  assert.equal(findPerch(row, [{ left: 74, right: 78, top: 0, bottom: 50 }], orbitFor(2)), null);
});

test("each ring grows symmetrically around twelve o'clock, with distinct circular hit targets", () => {
  for (let count = 1; count <= 18; count++) {
    const { points } = orbitFor(count);
    assert.equal(points.length, count);
    for (const ring of [points.slice(0, 6), points.slice(6)]) {
      ring.forEach(({x, y}, i) => {
        const opposite = ring[ring.length - 1 - i];
        assert.ok(x === -opposite.x && y === opposite.y);
      });
      if (ring.length % 2) assert.equal(ring[ring.length >> 1].x, 0);
    }
    const buttons = [{ x: 0, y: 0 }, ...points];
    buttons.forEach((a, i) => {
      for (const b of buttons.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 48);
    });
  }
  assert.deepEqual(orbitFor(1).points, [{x: 0, y: -50}]);
  assert.deepEqual(orbitFor(2).points, [{x: -25, y: -43}, {x: 25, y: -43}]);
  assert.deepEqual(orbitFor(7).points.slice(0, 6), orbitFor(6).points);
});

test("legacy settings show all actions, explicit empty and filtered selections survive", () => {
  assert.deepEqual(quickActions(null), ACTIONS);
  assert.deepEqual(quickActions([]), []);
  assert.deepEqual(quickActions(["quiet", "removed", "dice", "dice"]).map(a => a.id), ["dice", "quiet"]);
});

test("the floating menu keeps a free anchor and moves away from a blocked answer", () => {
  const area = { left: 0, right: 320, top: 0, bottom: 640 };
  const anchor = { x: 160, y: 200 };
  const orbit = menuFootprint(ACTIONS);
  assert.deepEqual(floatingDock(anchor, orbit, area, []), anchor);
  const answer = { left: 0, right: 320, top: 180, bottom: 240 };
  const dock = floatingDock(anchor, orbit, area, [answer]);
  for (const point of [{ x: 0, y: 0 }, ...orbit.points]) {
    const y = dock.y + point.y;
    assert.ok(y - 24 >= answer.bottom || y + 24 <= answer.top);
  }
  assert.equal(floatingDock(anchor, orbit, { ...area, right: 44 }, []), null);
});

test("a single dice shortcut leaves room for both guesses and replay near the viewport edge", () => {
  const orbit = menuFootprint(quickActions(["dice"]));
  const area = { left: 8, right: 312, top: 20, bottom: 400 };
  const dock = floatingDock({ x: 20, y: 30 }, orbit, area, []);
  for (const count of [1, 2]) {
    for (const { x, y } of orbitFor(count).points) {
      assert.ok(dock.x + x - 24 >= area.left && dock.y + y - 24 >= area.top);
    }
  }
});

test("jumps exhaust visible unvisited perches before reusing one", () => {
  const places = ["a", "b", "c"].map(id => ({ id }));
  const visited = new Set(["a", "b"]);
  assert.equal(chooseDestination(places, "a", visited).id, "c");
  visited.add("c");
  assert.notEqual(chooseDestination(places, "c", visited).id, "c");
  assert.equal(chooseDestination([places[0]], "a", visited), null);
});

test("manual jumps alternate an outer spot with the card edge, even after visiting home", () => {
  const home = { id: "lesson", home: true, inPage: true };
  const places = [home, { id: "sidebar" }, { id: "header" }];
  const visited = new Set(["lesson", "header"]);
  const side = chooseJump(places, "lesson", visited, false);
  assert.equal(side.id, "sidebar");
  visited.add(side.id);
  assert.equal(chooseJump(places, side.id, visited, true), home);
  assert.equal(chooseJump(places, home.id, visited, false).id, "header");
  assert.deepEqual([...visited], ["lesson", "header", "sidebar"]);
});

test("hidden home, no outer spots and a single visible perch have safe fallbacks", () => {
  const home = { id: "lesson", home: true, inPage: true };
  const other = { id: "week", inPage: true };
  const visited = new Set();
  assert.equal(chooseJump([home, other], home.id, visited, false), other);
  assert.equal(chooseJump([{ id: "header" }, { id: "sidebar" }], "header", visited, true).id, "sidebar");
  assert.equal(chooseJump([home], home.id, visited, true), null);
});

test("card-edge slots are distinct and only offered when the expanded orbit fits", () => {
  const row = { left: 0, right: 288, top: 0, bottom: 92 };
  const layouts = orbitFor(2);
  const slots = (area, blocked) => ["left", "center", "right"].map(align => findPerch(area, blocked, layouts, align)?.x);
  assert.deepEqual(slots(row, []), [49, 144, 239]);
  assert.deepEqual(slots({ ...row, right: 100 }, []), [undefined, 50, undefined]);
  assert.deepEqual(slots(row, [{ ...row, right: 104 }]), [undefined, undefined, 239]);
});

test("each home can be drawn on return; outbound jumps still go away from the card", t => {
  const homes = ["lesson", "lesson-left", "lesson-right"].map(id => ({ id, home: true, inPage: true }));
  const header = { id: "header" };
  const places = [...homes, header];
  const visited = new Set(places.map(p => p.id));
  const rng = t.mock.method(Math, "random");
  for (const [i, home] of homes.entries()) {
    rng.mock.mockImplementation(() => (i + 0.5) / homes.length);
    assert.equal(chooseJump(places, header.id, visited, true), home);
    assert.equal(chooseJump(places, home.id, visited, false), header);
  }
});
