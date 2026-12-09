import type { CanvasNode, NodeId, OrganizePlan } from "./types";
import { byCreation, chatNodes } from "./canvasOrganize";

type Size = { width: number; height: number };
type Position = { x: number; y: number };

/**
 * Positions for every chat node, from an organize plan. Each line (a node and the children that
 * continue it) is one column, stacked downward. A branch starts a new line level with the node it
 * left, in the nearest free column to the right (deep dive) or left (off-topic). Each line reserves
 * its whole height in its column, so lines can't overlap. Sticky notes get no position.
 */
export function layoutCanvas(
  nodes: CanvasNode[],
  plan: OrganizePlan,
  sizeOf: (node: CanvasNode) => Size,
  gap: { x: number; y: number },
): Record<NodeId, Position> {
  const chats = byCreation(chatNodes(nodes));
  if (chats.length === 0) return {};
  const byId = new Map(chats.map((n) => [n.id, n]));
  const parentOf = (n: CanvasNode): NodeId | undefined => {
    const p = n.data.chat.parentIds[0];
    return p !== undefined && p !== n.id && byId.has(p) ? p : undefined;
  };
  const childrenOf = new Map<NodeId, CanvasNode[]>();
  for (const n of chats) {
    const p = parentOf(n);
    if (p) childrenOf.set(p, [...(childrenOf.get(p) ?? []), n]);
  }
  const roots = chats.filter((n) => !parentOf(n));
  const origin = (roots[0] ?? chats[0]).position;
  const pitch = Math.max(...chats.map((n) => sizeOf(n).width)) + gap.x;
  const isSide = (id: NodeId) => plan[id]?.kind === "deep-dive" || plan[id]?.kind === "off-topic";

  // Columns of the tree being laid out; each tree gets its own, so trees never interleave.
  let columns = new Map<number, Array<[number, number]>>();
  const placed = new Map<NodeId, { col: number; y: number }>();

  const lineFrom = (start: CanvasNode): CanvasNode[] => {
    const line: CanvasNode[] = [];
    for (let n: CanvasNode | undefined = start; n && !placed.has(n.id) && !line.includes(n); ) {
      line.push(n);
      const kids: CanvasNode[] = (childrenOf.get(n.id) ?? []).filter((k) => !placed.has(k.id) && !line.includes(k));
      const next: NodeId | undefined = plan[n.id]?.next;
      n = kids.find((k) => k.id === next) ?? kids.find((k) => !isSide(k.id));
    }
    return line;
  };
  const heightOf = (line: CanvasNode[]) =>
    line.reduce((h, n, i) => h + sizeOf(n).height + (i > 0 ? gap.y : 0), 0);
  const isFree = (col: number, top: number, bottom: number) =>
    !(columns.get(col) ?? []).some(([t, b]) => top < b + gap.y && bottom + gap.y > t);

  const placeLine = (start: CanvasNode, col: number, top: number): void => {
    const line = lineFrom(start);
    columns.set(col, [...(columns.get(col) ?? []), [top, top + heightOf(line)]]);
    let y = top;
    for (const n of line) {
      placed.set(n.id, { col, y });
      y += sizeOf(n).height + gap.y;
    }
    for (const n of line) {
      const branchTop = placed.get(n.id)!.y;
      for (const kid of childrenOf.get(n.id) ?? []) {
        if (placed.has(kid.id)) continue;
        const dir = plan[kid.id]?.kind === "off-topic" ? -1 : 1;
        const bottom = branchTop + heightOf(lineFrom(kid));
        let c = col + dir;
        while (!isFree(c, branchTop, bottom)) c += dir;
        placeLine(kid, c, branchTop);
      }
    }
  };

  // Trees side by side, oldest first, then anything only reachable through a cycle. Each tree is
  // laid out on its own, then shifted so its leftmost column sits right of the previous tree.
  let rightEdge: number | null = null;
  for (const start of [...roots, ...chats]) {
    if (placed.has(start.id)) continue;
    columns = new Map();
    const earlier = new Set(placed.keys());
    placeLine(start, 0, 0);
    const tree = [...placed].filter(([id]) => !earlier.has(id));
    const cols = tree.map(([, p]) => p.col);
    const shift: number = rightEdge === null ? 0 : rightEdge + 1 - Math.min(...cols);
    for (const [id, p] of tree) placed.set(id, { col: p.col + shift, y: p.y });
    rightEdge = Math.max(...cols) + shift;
  }

  return Object.fromEntries(
    [...placed].map(([id, { col, y }]) => [id, { x: origin.x + col * pitch, y: origin.y + y }]),
  );
}

const TOPIC_TREE_ROOT_BRANCH_OFFSET = 1100;

/**
 * A reference-style tree: each root child owns one column and all its descendants stack beneath it.
 * The root stays centered over those columns. Separate roots and cycles become trees side by side.
 * Sticky notes get no position.
 */
export function layoutTopicTree(
  nodes: CanvasNode[],
  sizeOf: (node: CanvasNode) => Size,
  gap: { x: number; y: number },
): Record<NodeId, Position> {
  const forest = chatForest(nodes);
  if (!forest) return {};
  const { roots: forestRoots, children: forestChildren } = forest;
  const origin = forestRoots[0].position;

  const columnFrom = (start: CanvasNode): CanvasNode[] => {
    const column: CanvasNode[] = [];
    const stack = [start];
    while (stack.length > 0) {
      const n = stack.pop() as CanvasNode;
      column.push(n);
      const children = forestChildren.get(n.id) ?? [];
      for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
    }
    return column;
  };

  const placed: Record<NodeId, Position> = {};
  let nextLeft: number | undefined;
  for (const root of forestRoots) {
    const columns = (forestChildren.get(root.id) ?? []).map(columnFrom);
    const columnWidths = columns.map((column) => Math.max(...column.map((n) => sizeOf(n).width)));
    const columnsWidth = columnWidths.reduce((width, columnWidth, i) => width + columnWidth + (i > 0 ? gap.x : 0), 0);
    const treeWidth = Math.max(sizeOf(root).width, columnsWidth);
    const left = nextLeft ?? origin.x - (treeWidth - sizeOf(root).width) / 2;
    placed[root.id] = { x: left + (treeWidth - sizeOf(root).width) / 2, y: origin.y };

    const branchTop = origin.y + Math.max(TOPIC_TREE_ROOT_BRANCH_OFFSET, sizeOf(root).height + gap.y);
    let columnLeft = left + (treeWidth - columnsWidth) / 2;
    for (const [index, column] of columns.entries()) {
      let y = branchTop;
      for (const n of column) {
        placed[n.id] = { x: columnLeft + (columnWidths[index] - sizeOf(n).width) / 2, y };
        y += sizeOf(n).height + gap.y;
      }
      columnLeft += columnWidths[index] + gap.x;
    }
    nextLeft = left + treeWidth + gap.x;
  }
  return placed;
}

/**
 * Chat nodes as a forest, oldest root first. A node whose first parent is missing or itself is a
 * root; cycles are broken by accepting only edges to nodes not already reached. Null with no chats.
 */
function chatForest(nodes: CanvasNode[]): { roots: CanvasNode[]; children: Map<NodeId, CanvasNode[]> } | null {
  const chats = byCreation(chatNodes(nodes));
  if (chats.length === 0) return null;
  const byId = new Map(chats.map((n) => [n.id, n]));
  const parentOf = (n: CanvasNode): NodeId | undefined => {
    const p = n.data.chat.parentIds[0];
    return p !== undefined && p !== n.id && byId.has(p) ? p : undefined;
  };
  const childrenOf = new Map<NodeId, CanvasNode[]>();
  for (const n of chats) {
    const p = parentOf(n);
    if (p) childrenOf.set(p, [...(childrenOf.get(p) ?? []), n]);
  }
  const roots: CanvasNode[] = [];
  const children = new Map<NodeId, CanvasNode[]>();
  const reached = new Set<NodeId>();
  for (const start of [...chats.filter((n) => !parentOf(n)), ...chats]) {
    if (reached.has(start.id)) continue;
    roots.push(start);
    const stack = [start];
    while (stack.length > 0) {
      const n = stack.pop() as CanvasNode;
      if (reached.has(n.id)) continue;
      reached.add(n.id);
      const kids = (childrenOf.get(n.id) ?? []).filter((child) => !reached.has(child.id));
      children.set(n.id, kids);
      for (let i = kids.length - 1; i >= 0; i -= 1) stack.push(kids[i]);
    }
  }
  return { roots, children };
}

const MIND_MAP_FAN = (200 * Math.PI) / 180;
const MIND_MAP_PAIR = (140 * Math.PI) / 180;
const MIND_MAP_COLUMN_BELOW = (90 * Math.PI) / 180;
// Pair checks allowed while pushing apart (under a second at 300 nodes); bushy trees need hundreds of rounds.
const MIND_MAP_PAIR_BUDGET = 5e7;

/**
 * A mind map: each tree's first node in the middle with its children in a full ring around it. A node
 * with 3+ children fans them over up to 200 degrees on the side away from its parent (2 children: up to
 * 140), never wider than the slice its parent gave it; 1 child continues in the same direction. A list
 * of leaves whose slice is under 90 degrees stands as a column on its parent's outer side instead.
 * Branches that end up overlapping are pushed outward along their own direction until no two cards are
 * closer than `gap`, then pulled back in as far as they fit. Trees sit side by side; the first root
 * keeps its position. Sticky notes get no position.
 */
export function layoutMindMap(
  nodes: CanvasNode[],
  sizeOf: (node: CanvasNode) => Size,
  gap: { x: number; y: number },
): Record<NodeId, Position> {
  const forest = chatForest(nodes);
  if (!forest) return {};
  const placed: Record<NodeId, Position> = {};
  const first = forest.roots[0];
  const firstCenterY = first.position.y + sizeOf(first).height / 2;
  let nextLeft: number | undefined;
  for (const root of forest.roots) {
    const tree = subtreeOf(root, forest.children);
    const centers =
      mindMapCenters(root, tree, forest.children, sizeOf, gap) ?? topicTreeCenters(tree, sizeOf, gap);
    let minX = Infinity;
    let maxX = -Infinity;
    for (const n of tree) {
      const c = centers.get(n.id) as Position;
      minX = Math.min(minX, c.x - sizeOf(n).width / 2);
      maxX = Math.max(maxX, c.x + sizeOf(n).width / 2);
    }
    const rootCenter = centers.get(root.id) as Position;
    const dx = nextLeft === undefined ? root.position.x + sizeOf(root).width / 2 - rootCenter.x : nextLeft - minX;
    const dy = firstCenterY - rootCenter.y;
    for (const n of tree) {
      const c = centers.get(n.id) as Position;
      placed[n.id] = { x: c.x + dx - sizeOf(n).width / 2, y: c.y + dy - sizeOf(n).height / 2 };
    }
    // +1: exactly a gap apart can round to a hair under it.
    nextLeft = maxX + dx + gap.x + 1;
  }
  return placed;
}

/** The tree under `root` in pre-order, so every subtree is one contiguous run. */
function subtreeOf(root: CanvasNode, children: Map<NodeId, CanvasNode[]>): CanvasNode[] {
  const out: CanvasNode[] = [];
  const stack = [root];
  while (stack.length > 0) {
    const n = stack.pop() as CanvasNode;
    out.push(n);
    const kids = children.get(n.id) ?? [];
    for (let i = kids.length - 1; i >= 0; i -= 1) stack.push(kids[i]);
  }
  return out;
}

/** Card centres for one tree with the root at 0,0, or null if pushing apart didn't settle. */
function mindMapCenters(
  root: CanvasNode,
  tree: CanvasNode[],
  children: Map<NodeId, CanvasNode[]>,
  sizeOf: (node: CanvasNode) => Size,
  gap: { x: number; y: number },
): Map<NodeId, Position> | null {
  // Half extents of each card grown by half the gap: two grown cards that don't overlap are a gap apart.
  const half = new Map(tree.map((n) => [n.id, { w: (sizeOf(n).width + gap.x) / 2, h: (sizeOf(n).height + gap.y) / 2 }]));
  const leaves = new Map<NodeId, number>();
  for (let i = tree.length - 1; i >= 0; i -= 1) {
    const kids = children.get(tree[i].id) ?? [];
    leaves.set(tree[i].id, kids.length === 0 ? 1 : kids.reduce((sum, k) => sum + (leaves.get(k.id) as number), 0));
  }
  const center = new Map<NodeId, Position>([[root.id, { x: 0, y: 0 }]]);
  const dirOf = new Map<NodeId, number>([[root.id, 0]]);
  // The angle a branch may spread over. Fans stay inside it, so branches don't grow into each other.
  const wedge = new Map<NodeId, number>([[root.id, 2 * Math.PI]]);
  const depth = new Map<NodeId, number>([[root.id, 0]]);
  const parentOf = new Map<NodeId, NodeId>();
  // How close each child may come to its parent along its direction before the two cards touch.
  const reach = new Map<NodeId, number>();
  // Cards in a column move with their parent, never alone, so the column stays straight.
  const columnKid = new Set<NodeId>();

  for (const n of tree) {
    const kids = children.get(n.id) ?? [];
    if (kids.length === 0) continue;
    const isRoot = n.id === root.id;
    const dir = dirOf.get(n.id) as number;
    const total = leaves.get(n.id) as number;
    const room = wedge.get(n.id) as number;
    const c0 = center.get(n.id) as Position;
    const hp0 = half.get(n.id) as { w: number; h: number };
    // A list of leaves squeezed into a narrow slice: stack it as a column on the outer side instead of
    // a fan, so the cards sit side by side and no line runs behind another card.
    if (!isRoot && kids.length >= 2 && room < MIND_MAP_COLUMN_BELOW && kids.every((k) => (children.get(k.id) ?? []).length === 0)) {
      const side = Math.cos(dir) >= 0 ? 1 : -1;
      const height = kids.reduce((sum, k) => sum + 2 * (half.get(k.id) as { w: number; h: number }).h + 1, 0);
      // A column on a branch that points up or down grows away from the parent, not back across it.
      const sin = Math.sin(dir);
      let y = sin < -0.7 ? c0.y + hp0.h - height : sin > 0.7 ? c0.y - hp0.h : c0.y - height / 2;
      for (const k of kids) {
        const hk = half.get(k.id) as { w: number; h: number };
        center.set(k.id, { x: c0.x + side * (hp0.w + hk.w + 1), y: y + hk.h });
        y += 2 * hk.h + 1; // +1: exactly a gap apart can round to a hair under it
        dirOf.set(k.id, side > 0 ? 0 : Math.PI);
        depth.set(k.id, (depth.get(n.id) as number) + 1);
        parentOf.set(k.id, n.id);
        reach.set(k.id, Infinity);
        columnKid.add(k.id);
      }
      continue;
    }
    let angles: number[];
    if (kids.length === 1) {
      angles = [dir];
      // A chain leaves its siblings behind, so a list at its end may use a full fan again.
      wedge.set(kids[0].id, Math.max(room, MIND_MAP_FAN));
    } else {
      // The root's ring starts at the top and runs clockwise; a fan is centred on the parent's direction.
      const span = isRoot ? 2 * Math.PI : Math.min(kids.length === 2 ? MIND_MAP_PAIR : MIND_MAP_FAN, room);
      const lo = isRoot ? -Math.PI / 2 : dir - span / 2;
      let acc = 0;
      angles = kids.map((k) => {
        const share = leaves.get(k.id) as number;
        const a = lo + (span * (acc + share / 2)) / total;
        acc += share;
        wedge.set(k.id, (span * share) / total);
        return a;
      });
    }
    // Start far enough out that neighbours in the fan don't touch; pushing apart fixes the rest.
    let neighbour = 0;
    if (kids.length > 1) {
      let step = isRoot && kids.length > 2 ? 2 * Math.PI - (angles[angles.length - 1] - angles[0]) : Infinity;
      for (let i = 1; i < angles.length; i += 1) step = Math.min(step, angles[i] - angles[i - 1]);
      // The average card, not the largest: one tall card would push the whole fan far out.
      const sep = kids.reduce((sum, k) => {
        const h = half.get(k.id) as { w: number; h: number };
        return sum + 2 * Math.min(h.w, h.h);
      }, 0) / kids.length;
      neighbour = sep / (2 * Math.sin(Math.min(step, Math.PI) / 2));
    }
    const c = center.get(n.id) as Position;
    const hp = half.get(n.id) as { w: number; h: number };
    kids.forEach((k, i) => {
      const ux = Math.cos(angles[i]);
      const uy = Math.sin(angles[i]);
      const hk = half.get(k.id) as { w: number; h: number };
      // Shortest distance along the direction at which parent and child are a gap apart on one axis.
      const along = Math.min(
        Math.abs(ux) > 1e-9 ? (hp.w + hk.w) / Math.abs(ux) : Infinity,
        Math.abs(uy) > 1e-9 ? (hp.h + hk.h) / Math.abs(uy) : Infinity,
      );
      const d = Math.max(along, neighbour) + 1;
      center.set(k.id, { x: c.x + d * ux, y: c.y + d * uy });
      dirOf.set(k.id, angles[i]);
      depth.set(k.id, (depth.get(n.id) as number) + 1);
      parentOf.set(k.id, n.id);
      reach.set(k.id, along + 1);
    });
  }

  const index = new Map(tree.map((n, i) => [n.id, i]));
  const byIdIn = new Map(tree.map((n) => [n.id, n]));
  const size = new Map<NodeId, number>();
  for (let i = tree.length - 1; i >= 0; i -= 1) {
    const kids = children.get(tree[i].id) ?? [];
    size.set(tree[i].id, 1 + kids.reduce((sum, k) => sum + (size.get(k.id) as number), 0));
  }
  const pairs = Math.max(1, (tree.length * (tree.length - 1)) / 2);
  for (let checked = 0; checked <= MIND_MAP_PAIR_BUDGET; checked += pairs) {
    let moved = false;
    for (let i = 0; i < tree.length; i += 1) {
      for (let j = i + 1; j < tree.length; j += 1) {
        const a = tree[i];
        const b = tree[j];
        const ca = center.get(a.id) as Position;
        const cb = center.get(b.id) as Position;
        const ha = half.get(a.id) as { w: number; h: number };
        const hb = half.get(b.id) as { w: number; h: number };
        const ox = ha.w + hb.w - Math.abs(cb.x - ca.x);
        const oy = ha.h + hb.h - Math.abs(cb.y - ca.y);
        if (ox <= 0 || oy <= 0) continue;
        // The deeper branch moves; on a tie the later one in the tree. The root never moves.
        const ua = columnKid.has(a.id) ? (byIdIn.get(parentOf.get(a.id) as NodeId) as CanvasNode) : a;
        const ub = columnKid.has(b.id) ? (byIdIn.get(parentOf.get(b.id) as NodeId) as CanvasNode) : b;
        const mover = (depth.get(ua.id) as number) > (depth.get(ub.id) as number) ? ua : ub;
        const stepOut = Math.min(ox, oy) + 1;
        const ux = Math.cos(dirOf.get(mover.id) as number);
        const uy = Math.sin(dirOf.get(mover.id) as number);
        const from = index.get(mover.id) as number;
        for (let k = from; k < from + (size.get(mover.id) as number); k += 1) {
          const p = center.get(tree[k].id) as Position;
          center.set(tree[k].id, { x: p.x + stepOut * ux, y: p.y + stepOut * uy });
        }
        moved = true;
      }
    }
    if (!moved) {
      pullIn(tree, center, half, dirOf, parentOf, reach, size);
      return center;
    }
  }
  return null;
}

/**
 * Fan spacing and pushing apart leave branches further out than they need to be. Pull each branch
 * (parents first, twice) back toward its parent along its own direction, as far as it goes without
 * coming within the gap of any card outside it. A child always stays a gap away from its parent.
 */
function pullIn(
  tree: CanvasNode[],
  center: Map<NodeId, Position>,
  half: Map<NodeId, { w: number; h: number }>,
  dirOf: Map<NodeId, number>,
  parentOf: Map<NodeId, NodeId>,
  reach: Map<NodeId, number>,
  size: Map<NodeId, number>,
): void {
  // Whether the cards tree[from..to) shifted by dx,dy stay clear of every other card.
  const clear = (from: number, to: number, dx: number, dy: number): boolean => {
    for (let k = from; k < to; k += 1) {
      const ck = center.get(tree[k].id) as Position;
      const hk = half.get(tree[k].id) as { w: number; h: number };
      for (let m = 0; m < tree.length; m += 1) {
        if (m >= from && m < to) continue;
        const cm = center.get(tree[m].id) as Position;
        const hm = half.get(tree[m].id) as { w: number; h: number };
        if (Math.abs(ck.x + dx - cm.x) < hk.w + hm.w && Math.abs(ck.y + dy - cm.y) < hk.h + hm.h) return false;
      }
    }
    return true;
  };
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = 1; i < tree.length; i += 1) {
      const id = tree[i].id;
      const c = center.get(id) as Position;
      const p = center.get(parentOf.get(id) as NodeId) as Position;
      const slack = Math.hypot(c.x - p.x, c.y - p.y) - (reach.get(id) as number);
      if (slack < 1) continue;
      const ux = Math.cos(dirOf.get(id) as number);
      const uy = Math.sin(dirOf.get(id) as number);
      const to = i + (size.get(id) as number);
      // Slide in steps no longer than the smallest card in the branch, so it can't jump over a card
      // to a free spot behind it; then narrow down the last step.
      let stepLen = Infinity;
      for (let k = i; k < to; k += 1) {
        const hk = half.get(tree[k].id) as { w: number; h: number };
        stepLen = Math.min(stepLen, hk.w, hk.h);
      }
      let lo = 0;
      let hi = 0;
      while (lo < slack) {
        const next = Math.min(slack, lo + stepLen);
        if (!clear(i, to, -next * ux, -next * uy)) {
          hi = next;
          break;
        }
        lo = next;
      }
      for (let step = 0; hi > 0 && step < 12 && hi - lo > 1; step += 1) {
        const mid = (lo + hi) / 2;
        if (clear(i, to, -mid * ux, -mid * uy)) lo = mid;
        else hi = mid;
      }
      if (lo === 0) continue;
      for (let k = i; k < to; k += 1) {
        const q = center.get(tree[k].id) as Position;
        center.set(tree[k].id, { x: q.x - lo * ux, y: q.y - lo * uy });
      }
    }
  }
}

/** Fallback when a mind map won't settle: the topic tree layout, which never overlaps, as centres. */
function topicTreeCenters(
  tree: CanvasNode[],
  sizeOf: (node: CanvasNode) => Size,
  gap: { x: number; y: number },
): Map<NodeId, Position> {
  const positions = layoutTopicTree(tree, sizeOf, gap);
  return new Map(tree.map((n) => [n.id, { x: positions[n.id].x + sizeOf(n).width / 2, y: positions[n.id].y + sizeOf(n).height / 2 }]));
}
