// The signals drill: a short tutorial for players new to morse. Pure logic, tested in tests/drill.test.mjs.

// at: where the still target sits on the map (u, v from the top-left). All are in the lower part of the sheet so
// the tag is never hidden under the coach card at the top of the screen.
export const STEPS = [
  { branch: 'ground', word: 'E', at: [0.66, 0.63], title: 'A DOT', text: 'A quick press is a dot. Press once, quickly, and let go.' },
  { branch: 'sea', word: 'T', at: [0.28, 0.66], title: 'A DASH', text: 'Hold a little longer for a dash. Let go once the meter says DASH.' },
  { branch: 'air', word: 'A', at: [0.44, 0.76], title: 'DOT, THEN DASH', text: 'Marks are keyed left to right. One quick press, then one longer hold.' },
  { branch: 'ground', word: 'ME', at: [0.78, 0.7], title: 'TWO LETTERS', text: 'Finish a letter and its English appears under it. Then key the next letter.' },
  { branch: 'ground', word: 'GUN', at: [0.75, 0.72], kind: 'drop', title: 'LETTING GO', text: 'Changed your mind? Key the first letter to lock on, then press the brass DROP button to let go.' },
  { branch: 'sea', word: 'NET', at: [0.3, 0.72], title: 'A WHOLE ORDER', text: 'Finish the word and the guns fire. Olive tags call the battery, navy the destroyer, amber the anti-aircraft gun.' },
];

export const TIPS = {
  long: 'That one was held too long. A dot is a quick press.',
  short: 'That one was too quick. Hold on until the meter says DASH.',
  extra: 'One mark too many. Start that letter again.',
  dropFirst: 'Lock on first: key the first letter, then press DROP.',
  dropKilled: 'That destroyed it. This time, press DROP after the first letter.',
  dropDone: 'Let go. That target is free again.',
};

// code: the letter wanted, e.g. '.-'. keyed: what was keyed, ending in the wrong mark.
export function tipFor(code, keyed) {
  const i = keyed.length - 1;
  if (i >= code.length) return 'extra';
  return code[i] === '.' ? 'long' : 'short';
}

export class Drill {
  constructor(steps = STEPS) { this.steps = steps; this.index = 0; }
  get done() { return this.index >= this.steps.length; }
  get step() { return this.done ? null : this.steps[this.index]; }
  get place() { return `${Math.min(this.index + 1, this.steps.length)} of ${this.steps.length}`; }
  next() { this.index += 1; return this.step; }
}

// Which button of the menu is marked as the one to try first. campaigned: a campaign has just been played to its end, so
// this player knows the key, whether they ever took the drill or not.
export const firstPick = ({ drilled, campaigned = false }) => (drilled || campaigned ? 'campaign' : 'drill');
