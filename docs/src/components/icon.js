const ICONS = {
  bookmark: '<path d="M5 3h14v19l-7-5-7 5zM8 7h8"/>',
  abacus: '<path d="M3 3v18m18-18v18M3 8h18M3 16h18"/><rect x="6" y="5" width="4" height="6" rx="1"/><rect x="13" y="13" width="4" height="6" rx="1"/>',
  pencil: '<path d="m3 21 1-7L16 2l6 6L10 20zM5 14l5 5M14 5l5 5"/>',
  cloth: '<path d="m2 8 10-5 10 5-6 7 3 4-10 2-6-4 4-6z"/>',
  cookie: '<path d="M20 11q-5 0-5-4-4 0-4-5a10 10 0 1 0 11 11z"/><path d="M7 11h1m2 6h1m4-4h1"/>',
  crumbs: '<circle cx="7" cy="8" r="2"/><circle cx="16" cy="12" r="1.5"/><circle cx="10" cy="19" r="1"/>',
  heart: '<path d="M12 21 3 12C-2 4 7-1 12 6c5-7 14-2 9 6z"/>',
  flag: '<path d="M5 22V3q4-3 9 0t7 0v10q-4 3-9 0t-7 0"/>',
  masks: '<path d="M3 4q6 3 12 0v6q0 7-6 9-6-2-6-9zM15 8l6 1-1 7q-2 5-6 6"/><path d="M6 9h1m4 0h1m-6 4q3 3 6 0"/>',
  gamepad: '<path d="M7 6h10q4 0 5 11 0 4-4 1l-3-3H9l-3 3q-4 3-4-1Q3 6 7 6z"/><path d="M7 9v5m-2.5-2.5h5m5-.5h.1m3 2h.1"/>',
  drop: '<path d="M12 2S5 10 5 15a7 7 0 0 0 14 0c0-5-7-13-7-13z"/>',
  umbrella: '<path d="M2 12a10 10 0 0 1 20 0q-2-2-5 0-3-2-5 0-2-2-5 0-3-2-5 0zm10 0v7q0 4 4 1"/>',
  plane: '<path d="M2 10 22 2l-7 20-4-8zM11 14 22 2"/>',
  snowflake: '<path d="M12 2v20M3 7l18 10M3 17 21 7M9 4l3 3 3-3M9 20l3-3 3 3"/>',
  hat: '<path d="M2 18q10 5 20 0l-4-1-1-13q-5 2-10 0L6 17zM7 14h10"/>',
  rabbit: '<path d="M7 12Q1 1 5 2q4 0 6 9 2-11 6-10 3 2-2 11 5 2 4 6-1 5-8 4-8 0-7-6 0-2 3-4z"/><path d="M8 16h.1m6 0h.1"/>',
  bubble: '<circle cx="11" cy="13" r="8"/><path d="M7 12q1-3 4-3"/><circle cx="20" cy="4" r="2"/>',
  magnet: '<path d="M4 3h5v11a3 3 0 0 0 6 0V3h5v11a8 8 0 0 1-16 0zM4 8h5m6 0h5"/>',
  clip: '<path d="m8 13 7-8q3-3 6 0 2 2-1 6L10 21q-4 3-7-1-2-3 1-7L14 3m-7 13 8-9"/>',
  kite: '<path d="m3 8 12-6 6 8-11 7zM3 8l18 2M15 2l-5 15q0 6-7 4"/>',
  drum: '<ellipse cx="12" cy="9" rx="9" ry="3"/><path d="M3 9v9q9 6 18 0V9M6 12l3 7 4-7 4 7M4 2l10 4m5-5-4 4"/>',
  note: '<path d="M10 17V5l10-3v12M10 8l10-3"/><ellipse cx="7" cy="18" rx="3" ry="2"/><ellipse cx="17" cy="15" rx="3" ry="2"/>',
  butterfly: '<path d="M12 18V8m0 4C2-6-3 11 8 14c-10 2-4 12 4 3 8 9 14-1 4-3 11-3 6-20-4-2z"/>',
  pocket: '<path d="M3 6h18v10l-9 6-9-6zM5 10h14"/>',
  bell: '<path d="M3 17q4-3 4-8a5 5 0 0 1 10 0q0 5 4 8zM9 20q3 4 6 0"/>',
  cup: '<path d="M3 9h14v6q0 6-7 6t-7-6zm14 1h2a3 3 0 0 1 0 6h-2M7 6q-2-2 0-4m5 4q-2-2 0-4"/>',
  sprout: '<path d="M12 22v-9Q2 14 2 5q10-1 10 8 0-10 10-10 0 10-10 10"/>',
  bud: '<path d="M12 22V12m0 6q5-6 8-4-2 5-8 4m0-5q-7-2-5-10l5 4 5-4q2 8-5 10z"/>',
  flower: '<path d="M12 15v7m0-3 6-2M8 6c-3-7 9-7 7 0 8-2 7 8 0 7 0 7-9 5-8 0-8-1-6-9 1-7z"/><circle cx="11.5" cy="9.5" r="2"/>',
  seed: '<path d="M8 20q-6-9 9-16 5 13-9 16zM8 20l6-10"/>',
  moon: '<path d="M19 17A9 9 0 0 1 8 4a9 9 0 1 0 11 13z"/>',
  letter: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="m3 7 9 6 9-6"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m16.5 7.5-3 6-6 3 3-6z"/>',
  leaf: '<path d="M20 3C10 2 3 6 4 14c.5 4 5 6 9 4 6-3 7-10 7-15Z"/><path d="M3 21 15 9"/>',
  arrowUp: '<path d="M12 20V4m-7 7 7-7 7 7"/>',
  arrowDown: '<path d="M12 4v16m-7-7 7 7 7-7"/>',
  spiral: '<path d="M12 12c-1-2 2-4 4-2 3 3 0 7-4 7-6 0-9-6-6-11 4-6 13-5 16 2" stroke-width="3" />',
  wave: '<path d="M6 13 3.8 9.5a1.4 1.4 0 0 1 2.4-1.4l2.4 3.5-2.7-7a1.3 1.3 0 0 1 2.4-1l3 7-1.7-7.5a1.3 1.3 0 0 1 2.5-.6l2 7.5-.4-5.7a1.3 1.3 0 0 1 2.6-.2l.7 9 1.3-2.2a1.5 1.5 0 0 1 2.6 1.5L18 18a6.8 6.8 0 0 1-11.3.8L4 15a1.3 1.3 0 0 1 2-1.6l1.5 1.7"/>',
  vortex: '<path d="M20 10c1 6-7 11-13 8-5-3-3-9 2-11 5-2 10 1 8 5-1.5 3-7 4-8 1.5-.7-1.6 1.4-3 3.3-2.6"/><path d="m18 2 .8 2.3L21 5l-2.2.8L18 8l-.8-2.2L15 5l2.2-.7z"/>',
  home: '<path d="M3 10.5L12 3l9 7.5V20a2 2 0 0 1-2 2h-4v-7h-6v7H5a2 2 0 0 1-2-2z" />',
  learn: '<path d="M12 3a9 9 0 1 0 9 9" /><path d="M12 7v5l3 2" /><circle cx="12" cy="12" r="9" />',
  repeat: '<path d="M21 12a9 9 0 1 1-3-6.7" /><path d="M21 3v5h-5" /><path d="M3 12a9 9 0 0 0 15.5 6.3" /><path d="M3 21v-5h5" />',
  quiz: '<path d="M9 11l3 3 8-8" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />',
  stats: '<path d="M3 21V4" /><path d="M3 21h18" /><rect x="6" y="13" width="3" height="6" rx="1" /><rect x="11" y="9" width="3" height="10" rx="1" /><rect x="16" y="5" width="3" height="14" rx="1" />',
  dictionary: '<path d="M4 5a2 2 0 0 1 2-2h11v18H6a2 2 0 0 1-2-2z" /><path d="M17 3v18" /><path d="M8 7h5" /><path d="M8 11h3" />',
  settings: '<circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />',
  more: '<circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" />',
  audio: '<path d="M3 10v4a1 1 0 0 0 1 1h3l5 4V5L7 9H4a1 1 0 0 0-1 1z" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M18.5 5.5a9 9 0 0 1 0 13" />',
  close: '<path d="M18 6L6 18" /><path d="M6 6l12 12" />',
  menu: '<path d="M4 7h16" /><path d="M4 12h16" /><path d="M4 17h16" />',
  search: '<circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" />',
  check: '<path d="M5 12l5 5 9-11" />',
  arrowLeft: '<path d="M19 12H5" /><path d="M12 19l-7-7 7-7" />',
  arrowRight: '<path d="M5 12h14" /><path d="M12 5l7 7-7 7" />',
  warning: '<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4" /><path d="M12 17h.01" />',
  flame: '<path d="M12 2c0 4-4 5-4 9a4 4 0 0 0 8 0c0-1.5-1-2.5-1-4c0-1 .5-2 1-2.5c-1.5 0-3 .5-4 1.5" /><path d="M12 22a6 6 0 0 1-6-6c0-2 1-3.5 2-4.5" />',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />',
  party: '<path d="M5 8l2 14h10l2-14" /><path d="M8.5 8L7 3h10l-1.5 5" /><path d="M3 10v2a2 2 0 0 0 2 2" /><path d="M19 12v-2a2 2 0 0 1 2-2v2" /><path d="M12 3v-1" />',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z" /><path d="M5 4h3v3a3 3 0 0 1-3-3z" /><path d="M16 4h3a3 3 0 0 1-3 3z" /><path d="M10 13h4l-1 4h-2z" /><path d="M7 21h10" />',
  sparkle: '<path d="M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5z" /><path d="M19 14l.5 1.5L21 16l-1.5.5L19 18l-.5-1.5L17 16l1.5-.5z" />',
  target: '<circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.5" />',
};

// Seven possible pip positions cover all six faces at visor and button sizes.
const pips = [[7, 7], [17, 7], [7, 12], [12, 12], [17, 12], [7, 17], [17, 17]];
const dice = [[3], [0, 6], [0, 3, 6], [0, 1, 5, 6], [0, 1, 3, 5, 6], [0, 1, 2, 4, 5, 6]];
dice.forEach((face, i) => {
  ICONS[`die${i + 1}`] = '<rect x="2" y="2" width="20" height="20" rx="4"/>' +
    face.map(p => `<circle cx="${pips[p][0]}" cy="${pips[p][1]}" r="1.6" fill="currentColor" stroke="none"/>`).join("");
});

class LewIcon extends HTMLElement {
  static get observedAttributes() {
    return ["name", "size"];
  }

  connectedCallback() {
    this._render();
  }

  attributeChangedCallback() {
    this._render();
  }

  _render() {
    const name = this.getAttribute("name") || "";
    const rawSize = this.getAttribute("size") || "24";
    const size = Number(rawSize) || 24;
    const path = ICONS[name] || "";
    this.innerHTML = `
      <svg
        width="${size}"
        height="${size}"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
        focusable="false"
      >${path}</svg>
    `;
  }
}

customElements.define("lew-icon", LewIcon);
