// What the game uses that older Android web views lack.

// Canvas roundRect came with Chrome 99; the drawing library runs from Chrome 94. One radius for all four corners is all we use.
export function fillIn(canvasContext) {
  if (canvasContext.roundRect) return;
  canvasContext.roundRect = function roundRect(x, y, w, h, radius) {
    const r = Math.min(radius, w / 2, h / 2);
    this.moveTo(x + r, y);
    this.arcTo(x + w, y, x + w, y + h, r); this.arcTo(x + w, y + h, x, y + h, r); this.arcTo(x, y + h, x, y, r); this.arcTo(x, y, x + w, y, r);
    this.closePath();
  };
}
