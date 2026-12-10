import type { CanvasNode, NodeId } from "@shared/types";

/** Pages below `rootId` still to write: unwritten or failed. Follows each node's primary parent; nearest first. */
export function pagesToWrite(nodes: Record<NodeId, CanvasNode>, rootId: NodeId): NodeId[] {
  const kids = new Map<NodeId, NodeId[]>();
  for (const n of Object.values(nodes)) {
    const parent = n.data.chat.parentIds[0];
    if (parent) kids.set(parent, [...(kids.get(parent) ?? []), n.id]);
  }
  const out: NodeId[] = [];
  const queue = [...(kids.get(rootId) ?? [])];
  while (queue.length > 0) {
    const id = queue.shift() as NodeId;
    if (nodes[id]?.data.planned || pageFailed(nodes[id])) out.push(id);
    queue.push(...(kids.get(id) ?? []));
  }
  return out;
}

/** True once a page that was sent has stopped streaming (or was deleted). */
export function pageSettled(node: CanvasNode | undefined): boolean {
  if (!node) return true;
  if (node.data.planned) return false;
  const reply = [...node.data.chat.messages].reverse().find((m) => m.role === "assistant");
  return reply !== undefined && reply.status !== "streaming";
}

/** A tree page whose last run ended in an error, such as a usage limit. Write all sends it again. */
export function pageFailed(node: CanvasNode | undefined): boolean {
  if (!node?.data.treePage) return false;
  const last = node.data.chat.messages[node.data.chat.messages.length - 1];
  return last?.role === "assistant" && Boolean(last.error) && last.status !== "streaming";
}
