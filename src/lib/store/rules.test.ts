import assert from "node:assert/strict";
import { test } from "node:test";
import { variantKey } from "./catalog";
import {
  applyCancel,
  applyExchange,
  applyReturn,
  exchangeBlocker,
  myOrder,
  orderForAgent,
  returnBlocker,
  searchProducts,
} from "./rules";
import { seedSandbox } from "./seed";

const NOW = Date.parse("2026-11-27T12:00:00Z");
const fresh = () => seedSandbox("test-visitor", NOW);

test("another customer's order looks the same as a missing one", () => {
  const sb = fresh();
  assert.ok(sb.orders.some((o) => o.number === "1007"));
  assert.equal(myOrder(sb, "1007"), undefined);
  assert.equal(myOrder(sb, "#1042")?.number, "1042");
});

test("search ranks tagged matches and applies filters", () => {
  const { stock } = fresh();
  const rain = searchProducts(stock, { query: "waterproof jacket", max_price: 150 });
  assert.equal(rain[0].product_id, "ridge-rain-jacket");
  assert.ok(rain.every((r) => r.price <= 150));
  const mediumHoodie = searchProducts(stock, { query: "hoodie", color: "Navy", size: "S" });
  assert.equal(mediumHoodie.length, 0, "Navy S hoodie is out of stock");
  assert.deepEqual(searchProducts(stock, { query: "spaceship" }), []);
});

test("return window, final sale and processing orders block returns", () => {
  const sb = fresh();
  const o1021 = myOrder(sb, "1021")!;
  assert.match(returnBlocker(o1021, o1021.items[0], NOW)!, /outside the 30-day/);
  const o1033 = myOrder(sb, "1033")!;
  assert.match(returnBlocker(o1033, o1033.items[0], NOW)!, /Final-sale/);
  assert.equal(returnBlocker(o1033, o1033.items[1], NOW), null);
  const o1045 = myOrder(sb, "1045")!;
  assert.match(returnBlocker(o1045, o1045.items[0], NOW)!, /cancel it instead/);
});

test("exchanges need a different, in-stock variant and reserve it", () => {
  const sb = fresh();
  const o = myOrder(sb, "1038")!;
  const jacket = o.items[0];
  assert.match(exchangeBlocker(o, jacket, "Olive", "M", sb.stock, NOW)!, /out of stock/);
  assert.match(exchangeBlocker(o, jacket, "Olive", "S", sb.stock, NOW)!, /same colour and size/);
  assert.match(exchangeBlocker(o, jacket, "Purple", "M", sb.stock, NOW)!, /doesn't come in Purple/);

  const key = variantKey("ridge-rain-jacket", "Black", "M");
  const before = sb.stock[key];
  const res = applyExchange(sb, { orderNumber: "1038", itemId: jacket.id, color: "black", size: "m" }, NOW);
  assert.equal(res.ok, true);
  assert.equal(sb.stock[key], before - 1);
  assert.deepEqual(jacket.exchangeTo, { color: "Black", size: "M" });
  assert.equal(applyExchange(sb, { orderNumber: "1038", itemId: jacket.id, color: "Rust", size: "M" }, NOW).ok, false);
});

test("returns refund the right amount and can't be repeated", () => {
  const sb = fresh();
  const res = applyReturn(sb, { orderNumber: "1038", itemIds: ["1038-1", "1038-2"], reason: "Too small" }, NOW);
  assert.equal(res.ok, true);
  assert.match(res.message, /\$148/);
  assert.equal(applyReturn(sb, { orderNumber: "1038", itemIds: ["1038-1"], reason: "again" }, NOW).ok, false);
  assert.equal(applyReturn(sb, { orderNumber: "1007", itemIds: ["1007-1"], reason: "not mine" }, NOW).ok, false);
});

test("only unshipped orders can be cancelled, and cancelling restocks", () => {
  const sb = fresh();
  assert.equal(applyCancel(sb, { orderNumber: "1042" }).ok, false);
  const key = variantKey("linen-camp-shirt", "White", "M");
  const before = sb.stock[key];
  assert.equal(applyCancel(sb, { orderNumber: "1045" }).ok, true);
  assert.equal(sb.stock[key], before + 1);
  assert.equal(orderForAgent(myOrder(sb, "1045")!, NOW).status, "cancelled");
  assert.equal(applyCancel(sb, { orderNumber: "1045" }).ok, false);
});

test("an order in transit can be exchanged but not returned until it arrives", () => {
  const sb = fresh();
  const o = myOrder(sb, "1042")!;
  assert.match(returnBlocker(o, o.items[0], NOW)!, /hasn't been delivered yet/);
  assert.equal(exchangeBlocker(o, o.items[0], "Navy", "M", sb.stock, NOW), null);
  assert.equal(applyReturn(sb, { orderNumber: "1042", itemIds: ["1042-1"], reason: "early" }, NOW).ok, false);
});

test("an item listed twice is refunded once", () => {
  const res = applyReturn(fresh(), { orderNumber: "1038", itemIds: ["1038-1", "1038-1"], reason: "dup" }, NOW);
  assert.equal(res.ok, true);
  assert.match(res.message, /\$118 will be refunded/);
});
