// Registry order is the clockwise order, the keyboard order and the order in Settings.
export const ACTIONS = [
  { id: "hello", icon: "wave", run: pet => pet.greet() },
  { id: "jump", icon: "vortex", run: pet => pet.jump(), available: pet => pet.places.length > 1,
    unavailable: "noPlace" },
  { id: "breathe", icon: "leaf", run: pet => pet.breathe() },
  { id: "dice", icon: "die5", run: pet => pet.startDice() },
  { id: "album", icon: "dictionary", run: pet => pet.openRoom("album"),
    available: pet => !pet.main.querySelector("#quiz-mount"), unavailable: "afterLesson" },
  { id: "guide", icon: "compass", run: pet => pet.guide() },
  { id: "theatre", icon: "masks", run: pet => pet.nextAct() },
  { id: "arcade", icon: "gamepad", run: pet => pet.openRoom("arcade"),
    available: pet => !pet.main.querySelector("#quiz-mount"), unavailable: "afterLesson" },
  { id: "garden", icon: "sprout", run: pet => pet.water() },
  { id: "quiet", icon: "moon", run: pet => pet.toggleQuiet() },
];

export function quickActions(ids) {
  if (!Array.isArray(ids)) return ACTIONS;
  return ACTIONS.filter(action => ids.includes(action.id));
}
