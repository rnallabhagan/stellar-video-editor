import '@testing-library/jest-dom/vitest';

// jsdom has no pointer capture (dragging on the timeline asks for it).
if (!Element.prototype.setPointerCapture) {
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
}
