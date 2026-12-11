import { expect, test } from "bun:test";
import { fitSquareWidth } from "./squareFit.ts";

// Text of a fixed area wraps: height = area / width, plus a 60 px header.
const squareFor = (area) => (w) => area / w + 60 <= w;

test("short content keeps the minimum width", () => {
  expect(fitSquareWidth(squareFor(300_000), 1100, 3000)).toBe(1100);
});

test("long content widens until it is no taller than it is wide", () => {
  const w = fitSquareWidth(squareFor(4_000_000), 1100, 3000);
  expect(squareFor(4_000_000)(w)).toBe(true);
  expect(squareFor(4_000_000)(w - 9)).toBe(false);
});

test("content that never fits stops at the maximum", () => {
  expect(fitSquareWidth(squareFor(50_000_000), 1100, 3000)).toBe(3000);
});
