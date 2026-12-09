# Mind map layout (third Organize mode)

Date: 2026-12-09. Size: small change, short design.

## Why

The two Organize modes put children in one-sided columns. Conversation lanes sends every
"deep-dive" child to the right, so a node with 5 children becomes a long row going right.
Topic tree spreads only the root's children, and deeper siblings stack in one column. The user
wants a tree that is easy to read and use: children placed all around their parent.

## Goal

A third mode, "Mind map", in the same canvas menu as Topic tree and Conversation lanes.
The shape was picked from mockups (option "B3, a ring around every list"):

1. The first node of each tree sits in the middle. Its children go in a full circle around it.
2. A node with 3 or more children gets them in a fan on the side away from its own parent.
3. A node with 1 or 2 children continues outward in the same direction (2 children split a
   little to each side of that direction).
4. Cards keep their real size and stay level. Only positions change.
5. Hard rule: no two chat cards overlap after the layout.

## Non-goals

- No compact or small cards. Real chat cards stay as they are (user: box size does not matter).
- No AI call and no titling. This mode works like Topic tree, not like Conversation lanes.
- No live re-layout when nodes are added. New nodes are placed the way they are today.
- No new dependency (no ELK, no d3-force).

## Approaches

1. **Draw the fan, then push apart (picked).** Place children on the fan with a distance based
   on real card sizes, then check every pair of cards. When two overlap, push one branch
   outward along its own line, with all its descendants, and check again until nothing overlaps.
   Works for any card size. A very crowded fan ends up wide.
2. **Compute exact space up front.** Give each branch a slice of the circle sized by its whole
   subtree. Even result, but hard with tall cards and deep trees, and edge cases still overlap.
3. **Graph library (ELK, d3-force).** New dependency, force layouts change on every run, and
   none does "fan away from the parent" by itself. Rejected.

The user picked approach 1.

## Design

- `src/shared/types.ts`: `OrganizeMode` gets `"mind-map"`.
- `src/shared/canvasOrganize.ts`: the saved-mode check (line ~154) accepts `"mind-map"`, or a
  saved mind map loses its mode on reload.
- `src/shared/canvasLayout.ts`: new `layoutMindMap(nodes, sizeOf, gap)` with the same signature
  and the same forest walk as `layoutTopicTree` (roots, cycle breaking, sticky notes get no
  position, first root keeps its position as the origin).
  - Work in card centres. Angle 0 points right; the root's ring starts at the top and goes
    clockwise. A child's slice of its fan is weighted by its number of leaf nodes.
  - Fan of 3 or more children: about 200 degrees, centred on the direction from the parent.
    Two children: about 70 degrees. One child: same direction.
  - Start distance from parent to child: big enough that the two cards' rectangles plus `gap`
    don't touch along that direction, and that neighbouring children in the fan don't touch.
  - Push pass: for every overlapping pair of cards (rectangle plus half of `gap` on each side),
    move the branch whose fan point is further from the tree root outward along its own
    direction, with its whole subtree. Repeat until there is no overlap. Cap the rounds; if the
    cap is hit, keep pushing the remaining pairs one at a time so the result never overlaps.
  - Separate trees (several roots) go side by side, left to right, each with its own bounding box.
  - Return top-left positions, like the other layouts.
- `src/renderer/src/hooks/useCanvasStore.ts` `organize`: call `layoutMindMap` when
  `mode === "mind-map"`. Skip the AI plan, as for `"topic-tree"`.
- `src/renderer/src/components/Canvas/CanvasPane.tsx`: after a mind map, fit the view to the
  whole tree (the current fitView only runs for topic tree).
- `src/renderer/src/components/CanvasManager/CanvasItem.tsx`: a third menu item "Mind map",
  next to Topic tree, with a lucide icon. "Undo organize" works unchanged.
- Docs: none. The README does not describe the Organize modes today.

## Tests

- `src/shared/canvasLayout.test.mjs`: the 4 mockup cases (list of 5, deeper tree, long chat
  with side branches, list in the middle of a chat): every chat node gets a position, sticky
  notes get none, children of a 3+ node are on the far side from its parent.
- No-overlap property test: many seeded random trees with random widths (450 to 1100) and
  heights (96 to 2000); assert no two placed rectangles overlap.
- `canvasOrganize.test.mjs`: a saved `"mind-map"` mode survives a reload.

## Left to the builder

Exact fan angles, the push step size and the round cap, the menu icon, and the name of the
fitView condition. Tune by eye on the user's real canvas (`cAGRmTTYet`, 10 nodes).

## Changes after trying it on the real canvas (2026-12-09)

- Fans stay inside the slice their parent gave them; a chain gets a full fan back.
- After pushing apart, branches are pulled back toward their parents in short slides (the first
  version left edges up to 12,900 px long).
- Organize and Undo organize re-attach every edge on the sides that face each other, as a drag does
  (children above or left of a parent got lines looping through other cards).
- A list of leaves squeezed into a slice under 90 degrees becomes a column on the parent's outer side
  (fans of real 1100 px cards in narrow slices stacked cards behind each other, with lines through them).
