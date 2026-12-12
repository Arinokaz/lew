export const GAZE_RADIUS = 110;
const FULL_TURN = 2 * Math.PI;

// Coordinates are relative to the robot, so mouse and finger use the same
// recognizer. An approach must cross two distinct radii to count as a visit.
export class CompanionGestures {
  constructor() {
    this.reset();
  }

  reset() {
    this.endStroke();
    this.visits = 0;
    this.lastVisit = -Infinity;
    this.cooldownUntil = 0;
  }

  endStroke() {
    this.strokeSide = 0;
    this.crossings = 0;
    this.strokeTime = -Infinity;
    this.close = false;
    this.angle = null;
    this.rotation = 0;
    this.lastSample = -Infinity;
  }

  sample(dx, dy, time) {
    if (time < this.cooldownUntil) return null;
    const distance = Math.hypot(dx, dy);
    if (distance <= 25) this.close = true;
    if (this.close && distance >= 58) {
      this.close = false;
      this.visits = time - this.lastVisit <= 2500 ? this.visits + 1 : 1;
      this.lastVisit = time;
    }

    // At the centre the angle is undefined. Across the ±π seam, use the
    // shortest signed arc: reversing direction unwinds, rather than adds turns.
    if (distance >= 10 && distance <= GAZE_RADIUS) {
      const angle = Math.atan2(dy, dx);
      if (this.angle !== null && time - this.lastSample < 900) {
        const delta = angle - this.angle;
        const arc = Math.atan2(Math.sin(delta), Math.cos(delta));
        this.rotation = Math.abs(arc) <= Math.PI / 2 ? this.rotation + arc : 0;
      } else {
        this.rotation = 0;
      }
      this.angle = angle;
      this.lastSample = time;
    } else {
      this.rotation = 0;
      this.angle = null;
    }

    let mood = null;
    // Three passes across the visor. Circling, jitter at the centre, or
    // lifting a finger between passes should never count as a caress.
    if (Math.abs(dy) > 8 || Math.abs(dx) > 22 || time - this.strokeTime > 700) {
      this.strokeSide = this.crossings = 0;
    }
    if (Math.abs(dy) <= 8 && Math.abs(dx) <= 22 && Math.abs(dx) >= 8) {
      const side = Math.sign(dx);
      if (this.strokeSide && side !== this.strokeSide) this.crossings++;
      this.strokeSide = side;
      this.strokeTime = time;
    }
    if (Math.abs(this.rotation) >= 3 * FULL_TURN - 0.06) mood = "dizzy";
    else if (this.visits >= 3) mood = "puzzled";
    else if (this.crossings >= 3) mood = "nestle";
    if (mood) {
      this.reset();
      this.cooldownUntil = time + 1600;
    }
    return mood;
  }
}
