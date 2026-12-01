// The same races as decide.test.ts, against a real MongoDB. Uses MONGODB_URI with a
// separate database (aisle_test) and removes everything it creates.
//   npm run test:db

import assert from "node:assert/strict";
import { after, before, test } from "node:test";

process.env.MONGODB_DB = "aisle_test"; // must be set before the config module loads

let mods: Awaited<ReturnType<typeof load>>;
async function load() {
  return {
    ...(await import("./conversations")),
    ...(await import("./db")),
    ...(await import("./decisions")),
    ...(await import("./sandbox")),
  };
}

const visitors: string[] = [];
const newVisitor = () => {
  const id = crypto.randomUUID();
  visitors.push(id);
  return id;
};
const pendingReturn = (id: string, orderNumber: string, itemIds: string[], conversationId = "none") => ({
  id,
  kind: "return" as const,
  payload: { orderNumber, itemIds, reason: "test" },
  title: `Return from #${orderNumber}`,
  details: [],
  status: "pending" as const,
  conversationId,
  createdAt: new Date().toISOString(),
});
const addRequests = (visitor: string, ...list: ReturnType<typeof pendingReturn>[]) =>
  mods.updateSandbox(visitor, (sb) => {
    sb.proposals.push(...list);
    return { save: true, value: null };
  });

before(async () => {
  mods = await load();
});
after(async () => {
  const c = await mods.collections();
  await c.sandboxes.deleteMany({ _id: { $in: visitors } });
  await c.conversations.deleteMany({ visitor: { $in: visitors } });
  await (await mods.db()).client.close();
});

test("the same Confirm sent 10 times at once runs once", async () => {
  const v = newVisitor();
  await addRequests(v, pendingReturn("A", "1038", ["1038-1"]));
  const results = await Promise.all(Array.from({ length: 10 }, () => mods.decideForVisitor(v, "A", "confirm")));
  assert.equal(results.filter((r) => r.value.kind === "answered").length, 1);
  const sb = await mods.getSandbox(v);
  assert.equal(sb.activity.filter((a) => a.text.startsWith("Customer confirmed")).length, 1);
});

test("different Confirms at once are all kept", async () => {
  const v = newVisitor();
  await addRequests(v, pendingReturn("A", "1038", ["1038-1"]), pendingReturn("B", "1033", ["1033-2"]), pendingReturn("C", "1038", ["1038-2"]));
  await Promise.all(["A", "B", "C"].map((id) => mods.decideForVisitor(v, id, "confirm")));
  assert.deepEqual((await mods.getSandbox(v)).proposals.map((p) => p.status), ["confirmed", "confirmed", "confirmed"]);
});

test("many first requests at once share one store", async () => {
  const v = newVisitor();
  const stores = await Promise.all(Array.from({ length: 8 }, () => mods.getSandbox(v)));
  assert.equal(new Set(stores.map((s) => s.version)).size, 1);
});

test("a store saved before versions existed can still be changed", async () => {
  const v = newVisitor();
  await addRequests(v, pendingReturn("A", "1038", ["1038-1"]));
  await (await mods.collections()).sandboxes.updateOne({ _id: v }, { $unset: { version: "" } });
  const results = await Promise.all([1, 2, 3].map(() => mods.decideForVisitor(v, "A", "confirm")));
  assert.equal(results.filter((r) => r.value.kind === "answered").length, 1);
});

test("a Confirm pressed while a reply is being written is kept, in the store and the chat", async () => {
  const v = newVisitor();
  const turn = await mods.startConversation(v);
  const id = turn.conversation._id;
  await addRequests(v, pendingReturn("A", "1038", ["1038-1"], id));
  await mods.recordDecision(v, id, { type: "assistant", id: "x", text: "earlier" }, "older note");

  // The reply has read the conversation and is still running when the customer confirms.
  const usedNotes = ["older note"];
  await mods.decideForVisitor(v, "A", "confirm");
  await mods.updateSandbox(v, (sb) => {
    sb.proposals.push(pendingReturn("B", "1033", ["1033-2"], id));
    return { save: true, value: null };
  });
  await mods.finishTurn(turn, {
    history: [{ role: "user", parts: [{ text: "hi" }] }],
    usedNotes,
    usage: { modelCalls: 1, inputTokens: 1, outputTokens: 1 },
  });

  const sb = await mods.getSandbox(v);
  assert.deepEqual(sb.proposals.map((p) => p.status), ["confirmed", "pending"]);
  const c = (await (await mods.collections()).conversations.findOne({ _id: id }))!;
  assert.ok(c.events.some((e) => e.type === "action" && e.ok));
  assert.equal(c.notes.length, 1, "the used note is gone and the new one is kept");
  assert.match(c.notes[0], /^\[Store update\] The customer confirmed request A/);
  assert.equal(c.history.length, 1);
  assert.equal(c.busy, undefined);
});

test("a conversation answers one message at a time", async () => {
  const v = newVisitor();
  const first = await mods.startConversation(v);
  const id = first.conversation._id;
  assert.equal(await mods.claimTurn(v, id), "busy");
  await mods.abandonTurn(first);
  const claims = await Promise.all(Array.from({ length: 6 }, () => mods.claimTurn(v, id)));
  assert.equal(claims.filter((c) => c !== "busy" && c !== null).length, 1);
  assert.equal(await mods.claimTurn(newVisitor(), id), null, "another visitor can't see the conversation");
});

test("a reply that outlived its lock can't overwrite the one that replaced it", async () => {
  const v = newVisitor();
  const old = await mods.startConversation(v);
  const id = old.conversation._id;
  const { conversations } = await mods.collections();
  await conversations.updateOne({ _id: id }, { $set: { "busy.until": new Date(Date.now() - 1000) } });
  const next = await mods.claimTurn(v, id);
  assert.ok(next && next !== "busy");
  const usage = { modelCalls: 0, inputTokens: 0, outputTokens: 0 };
  await mods.finishTurn(old, { history: [{ role: "user", parts: [{ text: "old" }] }], usedNotes: [], usage });
  assert.equal((await conversations.findOne({ _id: id }))!.history.length, 0);
  await mods.finishTurn(next, { history: [{ role: "user", parts: [{ text: "new" }] }], usedNotes: [], usage });
  assert.equal((await conversations.findOne({ _id: id }))!.history[0].parts![0].text, "new");
});
