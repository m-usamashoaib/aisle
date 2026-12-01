import assert from "node:assert/strict";
import { test } from "node:test";
import { variantKey } from "./catalog";
import { casUpdate, memoryStore } from "./cas";
import { decide, type Decision } from "./decide";
import { seedSandbox } from "./seed";
import type { Proposal } from "./types";

const NOW = Date.parse("2026-11-27T12:00:00Z");

const base = { title: "Test request", details: [], status: "pending" as const, conversationId: "c", createdAt: new Date(NOW).toISOString() };
const ret = (id: string, orderNumber: string, itemIds: string[]): Proposal => ({
  ...base,
  id,
  kind: "return",
  payload: { orderNumber, itemIds, reason: "test" },
});
const swap = (id: string, color: string, size: string): Proposal => ({
  ...base,
  id,
  kind: "exchange",
  payload: { orderNumber: "1042", itemId: "1042-1", color, size },
});

function storeWith(...proposals: Proposal[]) {
  const sb = seedSandbox("test-visitor", NOW);
  sb.proposals.push(...proposals);
  const store = memoryStore(sb);
  return { ...store, answer: (id: string, d: Decision = "confirm") => store.update((s) => decide(s, id, d, NOW)) };
}

test("pressing Confirm many times at once runs the action once", async () => {
  const s = storeWith(swap("A", "Navy", "M"));
  const key = variantKey("harbor-hoodie", "Navy", "M");
  const before = (await s.read()).stock[key];
  const results = await Promise.all(Array.from({ length: 8 }, () => s.answer("A")));
  assert.equal(results.filter((r) => r.kind === "answered").length, 1);
  assert.equal(results.filter((r) => r.kind === "already_answered").length, 7);
  assert.equal((await s.read()).stock[key], before - 1, "stock reserved once");
});

test("different requests confirmed at once are all kept", async () => {
  const s = storeWith(ret("A", "1038", ["1038-1"]), ret("B", "1033", ["1033-2"]), swap("C", "Navy", "M"));
  await Promise.all(["A", "B", "C"].map((id) => s.answer(id)));
  const sb = await s.read();
  assert.deepEqual(sb.proposals.map((p) => p.status), ["confirmed", "confirmed", "confirmed"]);
  assert.equal(sb.activity.filter((a) => a.text.startsWith("Customer confirmed")).length, 3);
});

test("two requests for the last item in stock: only one gets it", async () => {
  const sb = seedSandbox("test-visitor", NOW);
  sb.stock[variantKey("harbor-hoodie", "Navy", "M")] = 1;
  // A second hoodie on the same order, so both exchanges are otherwise allowed.
  const order = sb.orders.find((o) => o.number === "1042")!;
  order.items.push({ ...order.items[0], id: "1042-3" });
  const second = swap("B", "Navy", "M");
  if (second.kind === "exchange") second.payload.itemId = "1042-3";
  sb.proposals.push(swap("A", "Navy", "M"), second);
  const store = memoryStore(sb);
  await Promise.all(["A", "B"].map((id) => store.update((s) => decide(s, id, "confirm", NOW))));
  const after = await store.read();
  assert.equal(after.stock[variantKey("harbor-hoodie", "Navy", "M")], 0);
  assert.deepEqual(after.proposals.map((p) => p.status).sort(), ["confirmed", "failed"]);
});

test("confirm and decline at once: whichever is first wins, and the order agrees", async () => {
  const s = storeWith(ret("A", "1038", ["1038-1"]));
  const results = await Promise.all([s.answer("A", "confirm"), s.answer("A", "decline")]);
  assert.equal(results.filter((r) => r.kind === "answered").length, 1);
  const sb = await s.read();
  const item = sb.orders.find((o) => o.number === "1038")!.items[0];
  assert.equal(item.status, sb.proposals[0].status === "confirmed" ? "return_requested" : "ok");
});

test("a change based on an old copy can't overwrite a newer one", async () => {
  const s = storeWith(ret("A", "1038", ["1038-1"]));
  const stale = await s.read();
  await s.answer("A");
  assert.equal(await s.io.swap({ ...stale, version: stale.version + 1 }, stale.version), false);
  assert.equal((await s.read()).proposals[0].status, "confirmed");
});

test("the rules are checked again when the customer confirms", async () => {
  const s = storeWith(ret("A", "1021", ["1021-1"]), ret("B", "1007", ["1007-1"]));
  const late = await s.answer("A");
  assert.ok(late.kind === "answered" && !late.ok && /30-day/.test(late.text));
  const notMine = await s.answer("B");
  assert.ok(notMine.kind === "answered" && !notMine.ok && /wasn't found/.test(notMine.text));
  assert.equal((await s.read()).orders.find((o) => o.number === "1007")!.items[0].status, "ok");
});

test("unknown requests and unsaved changes leave the store alone", async () => {
  const s = storeWith();
  const before = await s.read();
  assert.deepEqual(await s.answer("NOPE"), { kind: "not_found" });
  await casUpdate(s.io, (sb) => {
    sb.orders = [];
    return { save: false, value: null };
  });
  assert.deepEqual(await s.read(), before);
});
