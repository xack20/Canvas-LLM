import { expect, test } from "bun:test";
import { pageFailed, pageSettled, pagesToWrite } from "./treeNodes.ts";

const node = (id, parent, extra = {}, messages = []) => ({
  id,
  type: "custom",
  position: { x: 0, y: 0 },
  data: { chat: { messages, parentIds: parent ? [parent] : [], childIds: [] }, ...extra },
});
const map = (...ns) => Object.fromEntries(ns.map((n) => [n.id, n]));

test("finds unwritten pages at any depth, nearest first, and skips written ones", () => {
  const nodes = map(
    node("root", null),
    node("b1", "root"),
    node("p1", "b1", { planned: { question: "q" } }),
    node("p2", "b1"),
    node("deep", "p2", { planned: { question: "q" } }),
    node("other", null, { planned: { question: "q" } }),
  );
  expect(pagesToWrite(nodes, "root")).toEqual(["p1", "deep"]);
  expect(pagesToWrite(nodes, "p1")).toEqual([]);
});

test("a page is settled once it has a finished reply and no pending question", () => {
  const reply = (status) => [{ id: "a", role: "assistant", blocks: [], createdAt: 0, status }];
  expect(pageSettled(undefined)).toBe(true);
  expect(pageSettled(node("x", null, { planned: { question: "q" } }))).toBe(false);
  expect(pageSettled(node("x", null, {}, []))).toBe(false);
  expect(pageSettled(node("x", null, {}, reply("streaming")))).toBe(false);
  expect(pageSettled(node("x", null, {}, reply("complete")))).toBe(true);
});

const failedReply = (status = "complete") => [
  { id: "u", role: "user", blocks: [], createdAt: 0, status: "complete" },
  { id: "a", role: "assistant", blocks: [], createdAt: 0, status, error: "You've hit your 5-hour limit" },
];

test("a tree page whose last reply is an error has failed; other nodes and good pages have not", () => {
  expect(pageFailed(node("p", null, { treePage: true }, failedReply()))).toBe(true);
  expect(pageFailed(node("p", null, { treePage: true }, failedReply("streaming")))).toBe(false);
  expect(pageFailed(node("p", null, {}, failedReply()))).toBe(false);
  const good = [{ id: "a", role: "assistant", blocks: [], createdAt: 0, status: "complete" }];
  expect(pageFailed(node("p", null, { treePage: true }, good))).toBe(false);
  expect(pageFailed(undefined)).toBe(false);
});

test("Write all picks failed pages too, in tree order", () => {
  const nodes = map(
    node("root", null),
    node("b1", "root"),
    node("p1", "b1", { treePage: true }, failedReply()),
    node("p2", "b1", { planned: { question: "q" }, treePage: true }),
    node("p3", "b1", { treePage: true }, [{ id: "a", role: "assistant", blocks: [], createdAt: 0, status: "complete" }]),
  );
  expect(pagesToWrite(nodes, "root")).toEqual(["p1", "p2"]);
});
