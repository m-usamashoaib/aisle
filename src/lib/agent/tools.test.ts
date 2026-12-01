import assert from "node:assert/strict";
import { test } from "node:test";
import { seedSandbox } from "../store/seed";
import { isWriteTool, runTool, TOOLS, type ToolName } from "./tools";

const NOW = Date.parse("2026-11-27T12:00:00Z");
const ctx = () => ({ sb: seedSandbox("test-visitor", NOW), now: NOW, conversationId: "c" });

/** Every tool that takes an order number, with otherwise valid arguments. */
const ORDER_TOOLS: Record<string, (n: string) => Record<string, unknown>> = {
  get_order: (n) => ({ order_number: n }),
  request_return: (n) => ({ order_number: n, item_ids: [`${n.replace(/\D/g, "")}-1`], reason: "too big" }),
  request_exchange: (n) => ({ order_number: n, item_id: `${n.replace(/\D/g, "")}-1`, new_color: "Navy", new_size: "M" }),
  cancel_order: (n) => ({ order_number: n }),
};

test("the list above covers every tool that takes an order number", () => {
  const takesOrder = Object.entries(TOOLS)
    .filter(([, t]) => "order_number" in (t.schema as { shape: object }).shape)
    .map(([name]) => name);
  assert.deepEqual(takesOrder.sort(), Object.keys(ORDER_TOOLS).sort());
});

test("no order tool gives the model anything about another customer's order", () => {
  for (const [name, args] of Object.entries(ORDER_TOOLS)) {
    for (const spelling of ["1007", "#1007", " 1007 ", "order 1007", "10-07"]) {
      const c = ctx();
      const before = structuredClone(c.sb);
      const theirs = runTool(name, args(spelling), c);
      assert.equal(theirs.ok, false, `${name}(${spelling})`);
      assert.deepEqual(c.sb, before, `${name}(${spelling}) changed the store`);
      // Apart from echoing what was typed, it's the same answer as for an order that doesn't exist.
      const missing = runTool(name, args("9999"), ctx());
      const strip = (o: unknown, typed: string) => JSON.stringify(o).replaceAll(typed, "N");
      assert.equal(strip(theirs, spelling), strip(missing, "9999"), `${name}(${spelling})`);
    }
  }
});

test("listing orders leaves out other customers' orders", () => {
  const out = JSON.stringify(runTool("list_my_orders", {}, ctx()));
  assert.ok(out.includes("1042"));
  assert.ok(!/1007|Parka|another-customer/.test(out));
});

test("write tools only ever add a pending request or a ticket", () => {
  const calls: [ToolName, Record<string, unknown>][] = [
    ["request_return", { order_number: "1038", item_ids: ["1038-1"], reason: "too small" }],
    ["request_exchange", { order_number: "1042", item_id: "1042-1", new_color: "Navy", new_size: "M" }],
    ["cancel_order", { order_number: "1045" }],
    ["hand_off_to_human", { reason: "other", summary: "Needs help." }],
  ];
  assert.deepEqual(calls.map(([n]) => n).sort(), Object.keys(TOOLS).filter(isWriteTool).sort(), "every write tool is covered");
  for (const [name, args] of calls) {
    const c = ctx();
    const before = structuredClone(c.sb);
    assert.equal(runTool(name, args, c).ok, true, name);
    assert.deepEqual(c.sb.orders, before.orders, `${name} changed an order`);
    assert.deepEqual(c.sb.stock, before.stock, `${name} changed stock`);
    assert.ok(c.sb.proposals.every((p) => p.status === "pending"), name);
    assert.equal(c.sb.proposals.length + c.sb.tickets.length, 1, name);
  }
});

test("read tools never change the store", () => {
  const args: Record<string, Record<string, unknown>> = {
    search_products: { query: "jacket" },
    get_product: { product_id: "harbor-hoodie" },
    list_my_orders: {},
    get_order: { order_number: "1042" },
    get_policy: { topic: "returns" },
  };
  for (const name of Object.keys(TOOLS).filter((n) => !isWriteTool(n))) {
    const c = ctx();
    const before = structuredClone(c.sb);
    assert.equal(runTool(name, args[name], c).ok, true, name);
    assert.deepEqual(c.sb, before, name);
  }
});

test("an item listed twice is returned and refunded once", () => {
  const c = ctx();
  runTool("request_return", { order_number: "1038", item_ids: ["1038-1", "1038-1"], reason: "too small" }, c);
  const [p] = c.sb.proposals;
  assert.ok(p.details.includes("Refund: $118 to your original payment method"));
  assert.deepEqual(p.kind === "return" && p.payload.itemIds, ["1038-1"]);
});

test("unknown tools and bad arguments are refused", () => {
  for (const [name, args] of [["refund_everything", {}], ["get_order", {}], ["request_return", { order_number: "1038", item_ids: [], reason: "x" }]] as const) {
    const c = ctx();
    const before = structuredClone(c.sb);
    assert.equal(runTool(name, args, c).ok, false, name);
    assert.deepEqual(c.sb, before, name);
  }
});
