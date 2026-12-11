export type EdgeHandlePair = {
  sourceHandle: string;
  targetHandle: string;
};

// Ported from avera's getEdgeHandles. Picks the best handle pair based on the
// relative positions of source and target. Position deltas alone are enough —
// node widths/heights would only refine center math, but the dominant axis of
// a position delta already gives the correct visual routing.
//
// Never returns target-bottom: edges should not enter a child from below
// (it produces a confusing upward loop).
export function getEdgeHandles(
  source: { x: number; y: number },
  target: { x: number; y: number },
): EdgeHandlePair {
  const deltaX = target.x - source.x;
  const deltaY = target.y - source.y;
  const absX = Math.abs(deltaX);
  const absY = Math.abs(deltaY);

  if (absX >= absY) {
    if (deltaX >= 0) {
      return { sourceHandle: "source-right", targetHandle: "target-left" };
    }
    return { sourceHandle: "source-left", targetHandle: "target-right" };
  }

  if (deltaY >= 0) {
    return { sourceHandle: "source-bottom", targetHandle: "target-top" };
  }
  if (deltaX >= 0) {
    return { sourceHandle: "source-right", targetHandle: "target-left" };
  }
  return { sourceHandle: "source-left", targetHandle: "target-right" };
}

/**
 * Edges with their handles picked again for where their nodes now are, as a drag does. For moves that
 * aren't drags (Organize, Undo organize), where a child can end up above or left of its parent.
 * Returns `edges` itself when nothing changed; an edge whose ends `pointOf` can't find is kept.
 */
export function reattachEdges<E extends { source: string; target: string; sourceHandle?: string; targetHandle?: string }>(
  edges: E[],
  pointOf: (id: string) => { x: number; y: number } | undefined,
): E[] {
  let changed = false;
  const next = edges.map((e) => {
    const src = pointOf(e.source);
    const tgt = pointOf(e.target);
    if (!src || !tgt) return e;
    const handles = getEdgeHandles(src, tgt);
    if (e.sourceHandle === handles.sourceHandle && e.targetHandle === handles.targetHandle) return e;
    changed = true;
    return { ...e, ...handles };
  });
  return changed ? next : edges;
}
