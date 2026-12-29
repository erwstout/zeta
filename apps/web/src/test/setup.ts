import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(cleanup);
// The app remembers its theme there.
afterEach(() => localStorage.clear());

// jsdom has no ResizeObserver; Radix (Checkbox) and dnd-kit measure with it.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// jsdom lacks these; Radix Select calls them when it opens.
Element.prototype.scrollIntoView ??= () => {};
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};

// Nor the Web Animations API, which dnd-kit uses to slide cards: every animation is over at once.
const done = { finished: Promise.resolve(), addEventListener() {}, cancel() {}, finish() {}, pause() {}, playState: "finished" };
Element.prototype.animate ??= () => done as unknown as Animation;
Element.prototype.getAnimations ??= () => [];
Document.prototype.getAnimations ??= () => [];
