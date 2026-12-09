// .mjs keeps the bun:test import out of `bun run typecheck`.
import { describe, expect, test } from "bun:test";
import { reattachEdges } from "./edgeHandles.ts";

describe("reattachEdges", () => {
  const at = { p: { x: 0, y: 0 }, up: { x: 300, y: -2000 }, left: { x: -2000, y: 100 }, down: { x: 0, y: 900 } };
  const pointOf = (id) => at[id];

  test("each edge leaves its parent on the side facing the child", () => {
    const edges = [
      { id: "1", source: "p", target: "up" },
      { id: "2", source: "p", target: "left" },
      { id: "3", source: "p", target: "down" },
    ];
    expect(reattachEdges(edges, pointOf).map((e) => [e.sourceHandle, e.targetHandle])).toEqual([
      ["source-right", "target-left"],
      ["source-left", "target-right"],
      ["source-bottom", "target-top"],
    ]);
  });

  test("keeps edges that already fit, and edges whose ends it can't find", () => {
    const fits = { id: "1", source: "p", target: "down", sourceHandle: "source-bottom", targetHandle: "target-top" };
    const lost = { id: "2", source: "p", target: "gone" };
    const edges = [fits, lost];
    expect(reattachEdges(edges, pointOf)).toBe(edges);
  });
});
