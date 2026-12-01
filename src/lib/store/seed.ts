import { findProduct, initialStock } from "./catalog";
import type { Order, OrderItem, OrderStatus, Sandbox } from "./types";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

type Line = [productId: string, color: string, size: string];

function order(
  number: string,
  status: OrderStatus,
  lines: Line[],
  times: { placed: number; shipped?: number; delivered?: number; eta?: number },
  now: number,
  customer = "you",
): Order {
  const iso = (offset?: number) => (offset === undefined ? undefined : new Date(now + offset).toISOString());
  const items: OrderItem[] = lines.map(([productId, color, size], i) => {
    const p = findProduct(productId);
    if (!p) throw new Error(`Unknown product ${productId}`);
    return { id: `${number}-${i + 1}`, productId, name: p.name, color, size, qty: 1, price: p.price, status: "ok" };
  });
  return {
    number,
    customer,
    status,
    placedAt: iso(times.placed)!,
    shippedAt: iso(times.shipped),
    deliveredAt: iso(times.delivered),
    eta: iso(times.eta),
    carrier: times.shipped !== undefined ? "UPS" : undefined,
    tracking: times.shipped !== undefined ? `JNP${number}TRK` : undefined,
    items,
    total: items.reduce((sum, it) => sum + it.price * it.qty, 0),
  };
}

/**
 * A fresh copy of the demo store for one visitor. Each order sets up a scenario:
 * a cancellable order, one in transit, returnable and final-sale items, one past
 * the return window, and one that belongs to another customer.
 */
export function seedSandbox(visitor: string, now = Date.now(), retentionHours = 24): Sandbox {
  const orders: Order[] = [
    order("1045", "processing", [["linen-camp-shirt", "White", "M"], ["canvas-tote", "Tan", "One size"]], { placed: -3 * HOUR }, now),
    order(
      "1042",
      "shipped",
      [["harbor-hoodie", "Navy", "L"], ["trail-socks-3pack", "Assorted", "M"]],
      { placed: -4 * DAY, shipped: -2 * DAY, eta: 2 * DAY },
      now,
    ),
    order(
      "1038",
      "delivered",
      [["ridge-rain-jacket", "Olive", "S"], ["merino-beanie", "Mustard", "One size"]],
      { placed: -16 * DAY, shipped: -14 * DAY, delivered: -12 * DAY },
      now,
    ),
    order(
      "1033",
      "delivered",
      [["clearance-graphic-tee", "Charcoal", "M"], ["everyday-tee", "Black", "M"]],
      { placed: -12 * DAY, shipped: -10 * DAY, delivered: -8 * DAY },
      now,
    ),
    order("1021", "delivered", [["field-chinos", "Khaki", "32"]], { placed: -50 * DAY, shipped: -48 * DAY, delivered: -45 * DAY }, now),
    order(
      "1007",
      "delivered",
      [["summit-down-parka", "Black", "M"]],
      { placed: -20 * DAY, shipped: -18 * DAY, delivered: -15 * DAY },
      now,
      "another-customer",
    ),
  ];

  return {
    _id: visitor,
    version: now,
    customer: { name: "Sam Rivera", email: "sam.rivera@example.com" },
    orders,
    stock: initialStock(),
    proposals: [],
    tickets: [],
    activity: [{ at: new Date(now).toISOString(), text: "Demo store created with 5 orders for Sam Rivera." }],
    createdAt: new Date(now),
    expiresAt: new Date(now + retentionHours * HOUR),
  };
}
