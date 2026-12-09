# Mind Map Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A third Organize mode, "Mind map", that places children all around their parent with no overlapping cards.

**Architecture:** A pure function `layoutMindMap` in `src/shared/canvasLayout.ts` (same inputs as `layoutTopicTree`) places a fan per node, then pushes overlapping branches outward. The store's `organize` calls it for `mode === "mind-map"`; the canvas menu gets a third item.

**Tech Stack:** TypeScript, React 19, Zustand, React Flow (`@xyflow/react`), Bun tests (`*.test.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-09-mind-map-layout-design.md`

## Global Constraints

- No new dependency.
- No AI call and no titling in this mode.
- Sticky notes get no position. Every chat node gets exactly one position.
- No two chat cards overlap (rectangle `width x height` from `sizeOf`, plus `gap` between them).
- Run each test file in its own `bun test <file>` process. Run `bun run typecheck` before done.
- Never commit to `main`; work on `feat/mind-map-layout`.

## Review Focus

- A long chain (60 nodes, 1 child each): must finish fast and go outward, not spiral back onto itself.
- One node with 12 children of mixed size: the ring must not overlap; test it.
- Very tall cards (2000 px) beside short ones: no overlap; covered by the random test.
- A cycle or a missing first parent: every chat placed once; test it.
- Only one chat node: it keeps its position.

---

### Task 1: `layoutMindMap` with tests

**Files:**
- Modify: `src/shared/canvasLayout.ts` (add after `layoutTopicTree`)
- Test: `src/shared/canvasLayout.test.mjs` (new `describe("layoutMindMap")`)

**Interfaces:**
- Produces: `export function layoutMindMap(nodes: CanvasNode[], sizeOf: (node: CanvasNode) => Size, gap: { x: number; y: number }): Record<NodeId, Position>` (top-left positions).

- [ ] **Step 1: Write the failing tests**, using the file's `node()`/`sticky` helpers and a local no-overlap check that takes per-node widths:
  - `a list of 5 sits all around its parent`: root `p` + 5 children; at least one child centre is above, below, left and right of `p`'s centre.
  - `a list in the middle of a chat fans away from its parent`: `q1 -> q2 -> q3 -> i1..i5`; every `i*` centre is further from `q2`'s centre than `q3`'s centre is.
  - `a long chain of 60 goes outward`: distance of node k's centre from root centre grows with k.
  - `12 children of mixed size never overlap`.
  - `random trees never overlap`: seeded generator (e.g. mulberry32), 200 trees of 1–40 nodes, widths 450–1100, heights 96–2000; no overlapping pair with `gap` applied.
  - `cycles, missing parents and several roots: every chat placed once, sticky notes not placed`.
  - `the first root keeps its position` and `same input gives the same output`.

- [ ] **Step 2: Run** `bun test src/shared/canvasLayout.test.mjs` — expect FAIL (`layoutMindMap` not exported).

- [ ] **Step 3: Implement `layoutMindMap`.** Reuse the forest walk of `layoutTopicTree` (extract it as a local helper both use, behaviour unchanged). Per tree, work in card centres:
  - Root ring: children over 360° starting at the top (−90°), clockwise; each child's slice is weighted by its leaf count.
  - Other nodes: 1 child → the node's own direction; 2 children → ±35° around it; 3+ → a 200° fan centred on it, weighted by leaf count.
  - Start distance: smallest distance along the direction where the parent and child rectangles (each grown by half the gap) stop touching, then raised so neighbouring fan children don't touch (arc length between them ≥ the larger child diagonal plus gap).
  - Push pass: loop over all pairs of placed rectangles (grown by half the gap); for an overlapping pair, move the subtree of the node that is deeper (ties: later in creation order) outward along that node's direction by the overlap amount plus 1 px. Repeat until a full sweep finds no overlap. Cap at 200 sweeps; then fall back to moving the deeper subtree straight right past the other card, which always ends the overlap.
  - Trees side by side, left to right, each starting right of the previous tree's bounding box plus `gap.x`. The first root keeps its current position.

- [ ] **Step 4: Run** `bun test src/shared/canvasLayout.test.mjs` — expect all PASS (old `layoutCanvas`/`layoutTopicTree` tests too).

- [ ] **Step 5: Commit** `feat(organize): add mind map layout`.

### Task 2: Wire the mode into the app

**Files:**
- Modify: `src/shared/types.ts:323` (`OrganizeMode` adds `"mind-map"`)
- Modify: `src/shared/canvasOrganize.ts:154` (accept `"mind-map"` when reading a saved canvas)
- Modify: `src/renderer/src/hooks/useCanvasStore.ts:671` (call `layoutMindMap` for `"mind-map"`)
- Modify: `src/renderer/src/components/Canvas/CanvasPane.tsx:156` (fitView after mind map: fit all chat nodes)
- Modify: `src/renderer/src/components/CanvasManager/CanvasItem.tsx:~329` (menu item "Mind map", lucide icon `Network`)
- Test: `src/shared/canvasOrganize.test.mjs`

**Interfaces:**
- Consumes: `layoutMindMap` from Task 1.

- [ ] **Step 1: Write the failing test** in `canvasOrganize.test.mjs`: a saved organized record with `mode: "mind-map"` keeps `mode === "mind-map"` after the existing read/sanitize function.
- [ ] **Step 2: Run** `bun test src/shared/canvasOrganize.test.mjs` — expect FAIL.
- [ ] **Step 3: Make the five edits above.** The AI plan stays only for `"conversation-lanes"`.
- [ ] **Step 4: Run** that test file (PASS), `bun test src/shared/canvasLayout.test.mjs` (PASS), and `bun run typecheck` (no errors).
- [ ] **Step 5: Commit** `feat(organize): add Mind map to the canvas menu`.

### Task 3: Check it in the real app

- [ ] Build (`bun run build` then the `dir` package, as in the install notes) and open a **copy** of the user's canvas `cAGRmTTYet`. Click Mind map. Expect: children around their parents, no overlapping cards, Undo organize restores positions.
- [ ] Tune fan angles or gaps only if it looks wrong; re-run Task 1 tests after any change.
