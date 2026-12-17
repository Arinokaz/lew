// All coordinates are CSS pixels in the viewport. The extra four pixels around
// the 44px controls leave room for their keyboard focus outlines.
const HALF = 24;
const rings = new Map();

function fits(x, y, area, blocked) {
  const left = x - HALF, right = x + HALF, top = y - HALF, bottom = y + HALF;
  return left >= area.left && right <= area.right && top >= area.top && bottom <= area.bottom &&
    !blocked.some(r => left < r.right && right > r.left && top < r.bottom && bottom > r.top);
}

export function orbitFor(count) {
  if (rings.has(count)) return rings.get(count);
  if (!Number.isInteger(count) || count < 0 || count > 18) throw new RangeError("Orbit holds up to 18 actions");
  const points = [];
  for (const [capacity, radius] of [[6, 50], [12, 100]]) {
    const n = Math.min(capacity, count - points.length);
    for (let i = 0; i < n; i++) {
      // Centre the occupied arc, not its first slot, on twelve o'clock.
      const angle = (i - (n - 1) / 2) * 2 * Math.PI / capacity;
      points.push({ x: Math.round(radius * Math.sin(angle)), y: -Math.round(radius * Math.cos(angle)) });
    }
  }
  const halfWidth = HALF + Math.max(0, ...points.map(p => Math.abs(p.x)));
  const up = HALF - Math.min(0, ...points.map(p => p.y));
  const down = HALF + Math.max(0, ...points.map(p => p.y));
  const orbit = { points, halfWidth, up, down };
  rings.set(count, orbit);
  return orbit;
}

// Choose one centre for the whole interaction, including a game's follow-up
// controls. In particular, a lone replay button sits higher than two arrows.
export function menuFootprint(shortcuts) {
  const normal = orbitFor(shortcuts.length);
  const dice = shortcuts.some(action => action.id === "dice");
  if (!dice && !shortcuts.some(action => action.id === "theatre")) return normal;
  const orbits = [normal, orbitFor(2)];
  if (dice) orbits.push(orbitFor(1));
  const points = [];
  for (const orbit of orbits) {
    for (const p of orbit.points) {
      if (!points.some(q => q.x === p.x && q.y === p.y)) points.push(p);
    }
  }
  return {
    points, halfWidth: Math.max(...orbits.map(o => o.halfWidth)),
    up: Math.max(...orbits.map(o => o.up)), down: Math.max(...orbits.map(o => o.down)),
  };
}

function* columns(area, align, halfWidth) {
  const mid = Math.round((area.left + area.right) / 2);
  // Leave the middle distinct even on a narrow phone.
  if (align === "left") {
    for (let x = area.left + halfWidth; x <= mid - HALF; x += 6) yield x;
  } else if (align === "right") {
    for (let x = area.right - halfWidth; x >= mid + HALF; x -= 6) yield x;
  } else {
    yield mid;
    if (align === "center") return;
    for (let d = 6; d <= (area.right - area.left) / 2; d += 6) {
      yield mid + d;
      yield mid - d;
    }
  }
}

export function findPerch(area, blocked, orbit, align) {
  const top = area.top + orbit.up, bottom = area.bottom - orbit.down;
  if (top > bottom || area.right - area.left < 2 * orbit.halfWidth) return null;
  const rows = new Set([Math.round((top + bottom) / 2), bottom, top]);
  for (const x of columns(area, align, orbit.halfWidth)) {
    for (const y of rows) {
      if (!fits(x, y, area, blocked)) continue;
      if (orbit.points.every(p => fits(x + p.x, y + p.y, area, blocked))) return { x, y };
    }
  }
  return null;
}

function viewportBounds() {
  const viewport = window.visualViewport;
  const view = { left: viewport?.offsetLeft || 0, top: viewport?.offsetTop || 0 };
  view.right = view.left + (viewport?.width || document.documentElement.clientWidth);
  view.bottom = view.top + (viewport?.height || innerHeight);
  return view;
}

// Keep the anchor if possible. In a crowded viewport compare a small grid
// of alternatives by occupied hit area, then by distance from the robot.
export function floatingDock(anchor, orbit, area, blocked) {
  const left = area.left + orbit.halfWidth, right = area.right - orbit.halfWidth;
  const top = area.top + orbit.up, bottom = area.bottom - orbit.down;
  if (right < left || bottom < top) return null;
  const x = Math.max(left, Math.min(right, anchor.x));
  const y = Math.max(top, Math.min(bottom, anchor.y));
  const points = [{x: 0, y: 0}, ...orbit.points];
  let best, least = Infinity, nearest = Infinity;
  function consider(cx, cy) {
    let overlap = 0;
    for (const p of points) {
      const px = cx + p.x, py = cy + p.y;
      for (const r of blocked) {
        const w = Math.min(px + HALF, r.right) - Math.max(px - HALF, r.left);
        const h = Math.min(py + HALF, r.bottom) - Math.max(py - HALF, r.top);
        if (w > 0 && h > 0) overlap += w * h;
      }
      if (overlap > least) return;
    }
    const distance = (cx - x) ** 2 + (cy - y) ** 2;
    if (overlap < least || (overlap === least && distance < nearest)) {
      best = { x: cx, y: cy };
      least = overlap;
      nearest = distance;
    }
  }
  consider(x, y);
  if (!least) return best;
  for (let i = 0; i <= 8; i++) {
    const cy = top + (bottom - top) * i / 8;
    consider(x, cy);
    for (let j = 0; j <= 6; j++) consider(left + (right - left) * j / 6, cy);
  }
  return best;
}

export function placeOverlay(shell, anchor, orbit) {
  const area = viewportBounds();
  const style = getComputedStyle(shell);
  area.left += parseFloat(style.getPropertyValue("--safe-left")) || 0;
  area.right -= parseFloat(style.getPropertyValue("--safe-right")) || 0;
  area.top += parseFloat(style.getPropertyValue("--safe-top")) || 0;
  area.bottom -= parseFloat(style.getPropertyValue("--safe-bottom")) || 0;
  const protectedElements = "button, a[href], input, select, textarea, summary, [role=button], [role=switch], .quiz__prompt, .cloze, .quiz-preview__head, .quiz-preview__translation, .toast";
  const blocked = [];
  for (const el of shell.querySelectorAll(protectedElements)) {
    if (el.closest("lew-companion")) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width && rect.height && rect.right > area.left && rect.left < area.right && rect.bottom > area.top && rect.top < area.bottom) blocked.push(rect);
  }
  return floatingDock(anchor, orbit, area, blocked);
}

export function collectPerches(shell, orbit) {
  const view = viewportBounds();
  const boxes = selector => [...shell.querySelectorAll(selector)].map(e => e.getBoundingClientRect()).filter(r => r.width && r.height);
  const chrome = boxes(".app-header, .app-nav");
  const toasts = boxes(".toast");
  const places = [];

  function add(id, rect, blocked, zone = null) {
    const inPage = !!zone?.closest("main");
    const area = { left: Math.max(rect.left, view.left), right: Math.min(rect.right, view.right),
      top: Math.max(rect.top, view.top), bottom: Math.min(rect.bottom, view.bottom) };
    if (area.right - area.left < HALF * 2 || area.bottom - area.top < HALF * 2) return;
    if (id === "lesson") {
      // Check the whole orbit against the full strip, not a third of its width.
      for (const align of ["center", "left", "right"]) {
        const perch = findPerch(area, blocked, orbit, align);
        if (!perch) continue;
        places.push({ ...perch, id: align === "center" ? id : `${id}-${align}`, inPage, zone, home: true });
      }
      return;
    }
    const perch = findPerch(area, blocked, orbit);
    if (perch) places.push({ ...perch, id, inPage, zone, home: id === "finish" });
  }

  for (const zone of shell.querySelectorAll("[data-companion-zone]")) {
    const rect = zone.getBoundingClientRect();
    if (!rect.height || rect.bottom < view.top || rect.top > view.bottom) continue;
    const container = zone.closest(".app-header, .app-nav");
    const ownChrome = container?.getBoundingClientRect();
    const blocked = chrome.filter(r => !ownChrome || r.top !== ownChrome.top || r.left !== ownChrome.left);
    blocked.push(...toasts);
    // Measure rendered text fragments, not their full-width heading containers.
    // This leaves real whitespace available even after wrapping or translation.
    const walker = document.createTreeWalker(zone, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode()) {
      if (!walker.currentNode.textContent.trim()) continue;
      range.selectNodeContents(walker.currentNode);
      blocked.push(...range.getClientRects());
    }
    for (const el of zone.querySelectorAll("button, a, input, select, textarea, summary, [tabindex], svg, streak-badge, .session-result__seal, .onboarding__mark, .dashboard__edition span")) {
      blocked.push(el.getBoundingClientRect());
    }
    // Clip to the actual scrollable sidebar and keep header buttons below
    // the phone's status bar and inside its horizontal safe-area padding.
    let bounds = rect;
    if (ownChrome) {
      const style = getComputedStyle(container);
      bounds = {
        left: Math.max(rect.left, ownChrome.left + parseFloat(style.paddingLeft)),
        right: Math.min(rect.right, ownChrome.right - parseFloat(style.paddingRight)),
        top: Math.max(rect.top, ownChrome.top + parseFloat(style.paddingTop)),
        bottom: Math.min(rect.bottom, ownChrome.bottom - parseFloat(style.paddingBottom)),
      };
    }
    add(zone.dataset.companionZone, bounds, blocked, zone);
  }
  // The desktop margins start outside the page, excluding the fixed sidebar.
  const page = shell.querySelector("main").getBoundingClientRect();
  const sidebar = shell.querySelector(".app-nav--sidebar").getBoundingClientRect();
  for (const [side, left, right] of [["left", sidebar.right, page.left], ["right", page.right, view.right]]) {
    const height = Math.max(170, orbit.up + orbit.down + 4);
    for (const fraction of [0.35, 0.7]) {
      const y = view.top + (view.bottom - view.top) * fraction;
      add(`${side}-${fraction}`, { left, right, top: y - height / 2, bottom: y + height / 2 }, [...chrome, ...toasts]);
    }
  }
  // Outside a quiz, return to the visible content perch nearest the centre.
  const x = (Math.max(view.left, page.left) + Math.min(view.right, page.right)) / 2;
  const y = (Math.max(view.top, page.top) + Math.min(view.bottom, page.bottom)) / 2;
  const content = places.filter(place => place.inPage);
  if (content.length && !content.some(place => place.home)) {
    content.sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
    content[0].home = true;
  }
  return places;
}

export function chooseDestination(places, current, visited) {
  const others = places.filter(place => place.id !== current);
  if (!others.length) return null;
  const choices = others.filter(place => !visited.has(place.id));
  if (choices.length) return choices[Math.floor(Math.random() * choices.length)];
  // Set insertion order is landing order. A cancelled jump consumes no visit.
  for (const id of visited) {
    const leastRecent = others.find(place => place.id === id);
    if (leastRecent) return leastRecent;
  }
}

export function chooseJump(places, current, visited, returning) {
  if (returning) {
    const homes = places.filter(place => place.home && place.id !== current);
    if (homes.length) return homes[Math.floor(Math.random() * homes.length)];
  }
  const outer = places.filter(place => !place.inPage);
  return chooseDestination(outer, current, visited) ||
    chooseDestination(places.filter(place => !place.home), current, visited) ||
    chooseDestination(places, current, visited);
}
