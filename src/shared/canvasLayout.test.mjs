// .mjs keeps the bun:test import out of `bun run typecheck`.
import { describe, expect, test } from "bun:test";
import { layoutCanvas, layoutMindMap, layoutTopicTree } from "./canvasLayout.ts";

const GAP = { x: 100, y: 80 };
const WIDTH = 1100;
const PITCH = WIDTH + GAP.x;

function node(id, parentIds, createdAt, position = { x: 0, y: 0 }) {
  return {
    id,
    type: "custom",
    position,
    data: { chat: { parentIds, childIds: [], messages: [{ id: `${id}-u`, role: "user", createdAt, blocks: [{ type: "text", text: id }] }] } },
  };
}
const sticky = { id: "s", type: "stickyNote", position: { x: 7, y: 7 }, data: { stickyText: "note", chat: { parentIds: [], childIds: [], messages: [] } } };

function layout(nodes, plan = {}, heights = {}) {
  const sizeOf = (n) => ({ width: WIDTH, height: heights[n.id] ?? 300 });
  const positions = layoutCanvas(nodes, plan, sizeOf, GAP);
  expectNoOverlap(positions, (id) => heights[id] ?? 300);
  return positions;
}

function expectNoOverlap(positions, heightOf) {
  const rects = Object.entries(positions).map(([id, p]) => ({ id, ...p, h: heightOf(id) }));
  for (const a of rects) {
    for (const b of rects) {
      if (a.id >= b.id) continue;
      const overlaps = a.x < b.x + WIDTH && b.x < a.x + WIDTH && a.y < b.y + b.h && b.y < a.y + a.h;
      expect(overlaps ? `${a.id} overlaps ${b.id}` : "").toBe("");
    }
  }
}

describe("layoutCanvas", () => {
  test("a single line stacks downward with the gap and no overlap", () => {
    const positions = layout([node("a", [], 1), node("b", ["a"], 2), node("c", ["b"], 3)]);
    expect(positions).toEqual({ a: { x: 0, y: 0 }, b: { x: 0, y: 380 }, c: { x: 0, y: 760 } });
  });

  test("a deep dive goes in the next column right, level with its branch point; off-topic goes left", () => {
    const nodes = [node("r", [], 1), node("m", ["r"], 2), node("d", ["r"], 3), node("o", ["r"], 4)];
    const positions = layout(nodes, { r: { next: "m" }, d: { kind: "deep-dive" }, o: { kind: "off-topic" } });
    expect(positions.m).toEqual({ x: 0, y: 380 });
    expect(positions.d).toEqual({ x: PITCH, y: 0 });
    expect(positions.o).toEqual({ x: -PITCH, y: 0 });
  });

  test("a branch whose column is taken at that height moves to the next free column", () => {
    const nodes = [
      node("r", [], 1), node("a", ["r"], 2), node("b", ["a"], 3),
      node("d1", ["r"], 4), node("d1c", ["d1"], 5),
      node("d2", ["a"], 6),
    ];
    const positions = layout(nodes, { d1: { kind: "deep-dive" }, d2: { kind: "deep-dive" } });
    expect(positions.d1).toEqual({ x: PITCH, y: 0 });
    expect(positions.d1c).toEqual({ x: PITCH, y: 380 });
    expect(positions.d2).toEqual({ x: 2 * PITCH, y: 380 });
  });

  test("plan.next picks which child continues; without it the oldest non-side child does", () => {
    const nodes = [node("r", [], 1), node("c1", ["r"], 2), node("c2", ["r"], 3)];
    expect(layout(nodes, { r: { next: "c2" } })).toMatchObject({ c2: { x: 0, y: 380 }, c1: { x: PITCH, y: 0 } });
    expect(layout(nodes)).toMatchObject({ c1: { x: 0, y: 380 }, c2: { x: PITCH, y: 0 } });
    expect(layout(nodes, { c1: { kind: "deep-dive" } })).toMatchObject({ c2: { x: 0, y: 380 }, c1: { x: PITCH, y: 0 } });
  });

  test("an only child marked deep-dive starts a new column", () => {
    const positions = layout([node("r", [], 1), node("k", ["r"], 2)], { k: { kind: "deep-dive" } });
    expect(positions.k).toEqual({ x: PITCH, y: 0 });
  });

  test("several roots sit side by side with no overlap between trees", () => {
    const nodes = [node("r1", [], 1), node("dd", ["r1"], 2), node("r2", [], 10), node("r2c", ["r2"], 11)];
    const positions = layout(nodes, { dd: { kind: "deep-dive" } });
    expect(positions.r2).toEqual({ x: 2 * PITCH, y: 0 });
    expect(positions.r2c).toEqual({ x: 2 * PITCH, y: 380 });
  });

  test("a later tree's off-topic branch stays right of the earlier tree, never inside it", () => {
    const nodes = [
      node("r1", [], 1), node("m1", ["r1"], 2), node("m2", ["m1"], 3), node("dd", ["m2"], 4),
      node("r2", [], 10), node("c2", ["r2"], 11), node("o2", ["r2"], 12),
    ];
    const positions = layout(nodes, { dd: { kind: "deep-dive" }, o2: { kind: "off-topic" } });
    const rightmostOfTree1 = Math.max(...["r1", "m1", "m2", "dd"].map((id) => positions[id].x));
    for (const id of ["r2", "c2", "o2"]) expect(positions[id].x).toBeGreaterThan(rightmostOfTree1);
    expect(positions.o2.x).toBeLessThan(positions.r2.x);
  });

  test("a cycle or a missing first parent still places every chat node exactly once", () => {
    const nodes = [node("a", ["b"], 1), node("b", ["a"], 2), node("c", ["missing"], 3), node("self", ["self"], 4)];
    const positions = layout(nodes);
    expect(Object.keys(positions).sort()).toEqual(["a", "b", "c", "self"]);
  });

  test("sticky notes get no position, and the same input gives the same output", () => {
    const nodes = [node("r", [], 1, { x: 40, y: -20 }), node("k", ["r"], 2), sticky];
    const first = layout(nodes);
    expect(first.s).toBeUndefined();
    expect(first.r).toEqual({ x: 40, y: -20 });
    expect(layout(nodes)).toEqual(first);
  });

  test("nodes of different widths are spaced by the widest and never overlap", () => {
    const widths = { r: 600, a: 1100, d: 900 };
    const nodes = [node("r", [], 1), node("a", ["r"], 2), node("d", ["r"], 3)];
    const positions = layoutCanvas(nodes, { d: { kind: "deep-dive" } }, (n) => ({ width: widths[n.id], height: 300 }), GAP);

    expect(positions.d.x - positions.r.x).toBe(1100 + GAP.x);
    const rects = Object.entries(positions).map(([id, p]) => ({ id, ...p, w: widths[id] }));
    for (const a of rects) {
      for (const b of rects) {
        if (a.id < b.id) expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + 300 && b.y < a.y + 300).toBe(false);
      }
    }
  });

  test("a tall node pushes the nodes below it down", () => {
    const positions = layout([node("a", [], 1), node("b", ["a"], 2)], {}, { a: 900 });
    expect(positions.b).toEqual({ x: 0, y: 980 });
  });
});

describe("layoutTopicTree", () => {
  function topic(nodes, heights = {}) {
    const positions = layoutTopicTree(nodes, (n) => ({ width: WIDTH, height: heights[n.id] ?? 300 }), GAP);
    expectNoOverlap(positions, (id) => heights[id] ?? 300);
    return positions;
  }

  test("each root branch and all its descendants share one column", () => {
    const nodes = [
      node("r", [], 1),
      node("a", ["r"], 2),
      node("b", ["r"], 3),
      node("a1", ["a"], 4),
      node("a1x", ["a1"], 5),
      node("a2", ["a"], 6),
    ];

    expect(topic(nodes)).toEqual({
      r: { x: 0, y: 0 },
      a: { x: -600, y: 1100 },
      b: { x: 600, y: 1100 },
      a1: { x: -600, y: 1480 },
      a1x: { x: -600, y: 1860 },
      a2: { x: -600, y: 2240 },
    });
  });

  test("columns stack independently using their own node heights", () => {
    const nodes = [
      node("r", [], 1),
      node("a", ["r"], 2),
      node("b", ["r"], 3),
      node("a1", ["a"], 4),
      node("b1", ["b"], 5),
    ];
    const positions = topic(nodes, { r: 900, a: 300, b: 500, a1: 300, b1: 300 });

    expect(positions.a.y).toBe(1100);
    expect(positions.b.y).toBe(1100);
    expect(positions.a1.y).toBe(1480);
    expect(positions.b1.y).toBe(1680);
  });

  test("separate roots sit side by side with their descendants", () => {
    const nodes = [node("r1", [], 1), node("dd", ["r1"], 2), node("r2", [], 10), node("r2c", ["r2"], 11)];
    expect(topic(nodes)).toEqual({
      r1: { x: 0, y: 0 },
      dd: { x: 0, y: 1100 },
      r2: { x: 1200, y: 0 },
      r2c: { x: 1200, y: 1100 },
    });
  });

  test("cycles and missing parents still place every chat once, but not sticky notes", () => {
    const nodes = [
      node("a", ["b"], 1),
      node("b", ["a"], 2),
      node("c", ["missing"], 3),
      node("self", ["self"], 4),
      sticky,
    ];
    const first = topic(nodes);

    expect(Object.keys(first).sort()).toEqual(["a", "b", "c", "self"]);
    expect(topic(nodes)).toEqual(first);
  });
});

describe("layoutMindMap", () => {
  const DEFAULT = { width: WIDTH, height: 300 };

  // Fails when two cards are closer than the gap on both axes.
  function expectNoOverlapWithGap(positions, sizeOfId) {
    const rects = Object.entries(positions).map(([id, p]) => ({ id, ...p, ...sizeOfId(id) }));
    for (const a of rects) {
      for (const b of rects) {
        if (a.id >= b.id) continue;
        const close =
          a.x < b.x + b.width + GAP.x && b.x < a.x + a.width + GAP.x &&
          a.y < b.y + b.height + GAP.y && b.y < a.y + a.height + GAP.y;
        expect(close ? `${a.id} overlaps ${b.id}` : "").toBe("");
      }
    }
  }

  function mind(nodes, sizes = {}) {
    const sizeOfId = (id) => sizes[id] ?? DEFAULT;
    const pos = layoutMindMap(nodes, (n) => sizeOfId(n.id), GAP);
    expectNoOverlapWithGap(pos, sizeOfId);
    const c = (id) => ({ x: pos[id].x + sizeOfId(id).width / 2, y: pos[id].y + sizeOfId(id).height / 2 });
    return { pos, c };
  }
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  test("a list of 5 sits all around its parent", () => {
    const nodes = [node("p", [], 1), ...[1, 2, 3, 4, 5].map((i) => node(`i${i}`, ["p"], 1 + i))];
    const { c } = mind(nodes);
    const p = c("p");
    const kids = [1, 2, 3, 4, 5].map((i) => c(`i${i}`));
    expect(kids.some((k) => k.y < p.y)).toBe(true);
    expect(kids.some((k) => k.y > p.y)).toBe(true);
    expect(kids.some((k) => k.x < p.x)).toBe(true);
    expect(kids.some((k) => k.x > p.x)).toBe(true);
  });

  test("a list in the middle of a chat fans away from its parent", () => {
    const items = [1, 2, 3, 4, 5].map((i) => node(`i${i}`, ["q3"], 3 + i));
    const { c } = mind([node("q1", [], 1), node("q2", ["q1"], 2), node("q3", ["q2"], 3), ...items]);
    const reach = dist(c("q3"), c("q2"));
    for (const i of [1, 2, 3, 4, 5]) expect(dist(c(`i${i}`), c("q2"))).toBeGreaterThan(reach);
  });

  test("a long chain of 60 keeps going outward", () => {
    const nodes = Array.from({ length: 60 }, (_, i) => node(`n${i}`, i ? [`n${i - 1}`] : [], i + 1));
    const { c } = mind(nodes);
    for (let i = 2; i < 60; i += 1) expect(dist(c(`n${i}`), c("n0"))).toBeGreaterThan(dist(c(`n${i - 1}`), c("n0")));
  });

  test("12 children of mixed size never overlap", () => {
    const sizes = { p: { width: 700, height: 1500 } };
    const nodes = [node("p", [], 1)];
    for (let i = 0; i < 12; i += 1) {
      nodes.push(node(`k${i}`, ["p"], 2 + i));
      sizes[`k${i}`] = { width: 450 + ((i * 137) % 650), height: 96 + ((i * 389) % 1900) };
    }
    expect(Object.keys(mind(nodes, sizes).pos)).toHaveLength(13);
  });

  test("random trees with random card sizes never overlap", () => {
    let seed = 42;
    const rand = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let run = 0; run < 200; run += 1) {
      const count = 1 + Math.floor(rand() * 40);
      const nodes = [];
      const sizes = {};
      for (let i = 0; i < count; i += 1) {
        const parent = i === 0 || rand() < 0.05 ? [] : [`n${Math.floor(rand() * i)}`];
        nodes.push(node(`n${i}`, parent, i + 1));
        sizes[`n${i}`] = { width: 450 + Math.floor(rand() * 651), height: 96 + Math.floor(rand() * 1905) };
      }
      expect(Object.keys(mind(nodes, sizes).pos)).toHaveLength(count);
    }
  });

  test("a bushy 22-node tree that needs many push rounds still comes out as a mind map", () => {
    // Found in review: it needed about 300 rounds and fell back to the topic tree layout.
    const parents = [-1, 0, 1, 2, 2, 2, 2, 5, 7, 2, 4, 2, 3, 5, 12, 5, 14, 2, 6, 18, 2, 9];
    const dims = [[537, 784], [537, 1262], [452, 1952], [880, 840], [524, 1528], [1037, 1563], [861, 1513], [616, 1318],
      [599, 1918], [467, 773], [777, 903], [560, 1302], [985, 1445], [1096, 147], [628, 349], [1082, 809], [925, 96],
      [762, 752], [555, 1398], [454, 1762], [1077, 341], [766, 1874]];
    const nodes = parents.map((p, i) => node(`n${i}`, p < 0 ? [] : [`n${p}`], i + 1));
    const sizes = Object.fromEntries(dims.map(([width, height], i) => [`n${i}`, { width, height }]));
    const { c } = mind(nodes, sizes);
    // A root with one child continues to the right; the topic tree would stack it straight below.
    expect(c("n1").x).toBeGreaterThan(c("n0").x + 500);
  });

  test("a hub with 9 branches of pages keeps every child close to its parent", () => {
    // The user's real canvas shape: a chat of 9, then a hub with 9 branches of 4-6 pages each.
    const nodes = [];
    const parentOf = {};
    const add = (id, parent) => {
      nodes.push(node(id, parent ? [parent] : [], nodes.length + 1));
      parentOf[id] = parent;
    };
    add("c0");
    for (let k = 1; k < 9; k += 1) add(`c${k}`, `c${k - 1}`);
    add("side", "c1");
    add("hub", "c8");
    [5, 4, 4, 5, 6, 5, 5, 6, 6].forEach((pages, b) => {
      add(`b${b}`, "hub");
      for (let j = 0; j < pages; j += 1) add(`b${b}p${j}`, `b${b}`);
    });
    const tall = ["b0p0", "b0p1", "c3", "c5", "c6"];
    const sizes = Object.fromEntries(nodes.map((n) => [n.id, {
      width: 1100,
      height: tall.includes(n.id) ? 1800 : n.id.includes("p") ? 204 : 400,
    }]));
    const { c } = mind(nodes, sizes);
    const edges = nodes.filter((n) => parentOf[n.id]).map((n) => dist(c(n.id), c(parentOf[n.id]))).sort((a, b) => a - b);
    // Before pulling branches back in: median 5000, longest 11400. A card plus the gap is 1200 wide.
    expect(edges[edges.length >> 1]).toBeLessThan(2500);
    expect(edges[edges.length - 1]).toBeLessThan(7000);
    // Each branch's pages are too many for its slice of the hub, so they stand in one straight column.
    for (let b = 0; b < 9; b += 1) {
      const xs = nodes.filter((n) => n.id.startsWith(`b${b}p`)).map((n) => Math.round(c(n.id).x));
      expect(new Set(xs).size).toBe(1);
    }
  });

  test("cycles, missing parents and several roots: every chat placed once, sticky notes not placed", () => {
    const nodes = [
      node("a", ["b"], 1),
      node("b", ["a"], 2),
      node("c", ["missing"], 3),
      node("self", ["self"], 4),
      node("r", [], 5),
      node("r1", ["r"], 6),
      sticky,
    ];
    expect(Object.keys(mind(nodes).pos).sort()).toEqual(["a", "b", "c", "r", "r1", "self"]);
  });

  test("the first root keeps its position, and the same input gives the same output", () => {
    const nodes = [node("p", [], 1, { x: 500, y: 700 }), node("a", ["p"], 2), node("b", ["p"], 3), node("b1", ["b"], 4)];
    const first = mind(nodes).pos;
    expect(first.p).toEqual({ x: 500, y: 700 });
    expect(mind(nodes).pos).toEqual(first);
  });

  test("a single chat node stays where it is", () => {
    expect(mind([node("only", [], 1, { x: 30, y: 40 })]).pos).toEqual({ only: { x: 30, y: 40 } });
  });
});
