// Store rules as plain functions over a sandbox: search, eligibility checks and
// the actions themselves. The agent's tools call these, and so does the confirm
// endpoint, so a rule is enforced in code no matter what the model says.

import { CATALOG, findProduct, variantKey, type Product } from "./catalog";
import type { CancelPayload, ExchangePayload, Order, OrderItem, ReturnPayload, Sandbox } from "./types";

export const RETURN_WINDOW_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;

const day = (iso?: string) => (iso ? iso.slice(0, 10) : undefined);
const normalizeOrderNumber = (n: string) => n.replace(/[^0-9]/g, "");

/** Only the signed-in customer's orders. Someone else's order looks exactly like a missing one. */
export function myOrder(sb: Pick<Sandbox, "orders">, orderNumber: string): Order | undefined {
  const n = normalizeOrderNumber(orderNumber);
  return sb.orders.find((o) => o.number === n && o.customer === "you");
}

/* ---------------- Catalog ---------------- */

export type SearchArgs = { query?: string; category?: string; max_price?: number; size?: string; color?: string };

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1);

function inStockSizes(stock: Record<string, number>, p: Product, color?: string) {
  const colors = color ? p.colors.filter((c) => c.toLowerCase() === color.toLowerCase()) : p.colors;
  return p.sizes.filter((size) => colors.some((c) => (stock[variantKey(p.id, c, size)] ?? 0) > 0));
}

export function searchProducts(stock: Record<string, number>, args: SearchArgs, limit = 5) {
  const q = words(args.query ?? "");
  const results = CATALOG.map((p) => {
    const haystack = new Set(words([p.name, p.category, p.description, ...p.tags, ...p.colors].join(" ")));
    const tags = new Set(p.tags.flatMap(words));
    // Tags and names count more than a passing mention in the description.
    const score = q.reduce(
      (s, w) => s + (tags.has(w) ? 3 : 0) + (words(p.name).includes(w) ? 2 : 0) + (haystack.has(w) ? 1 : 0),
      0,
    );
    return { p, score };
  })
    .filter(({ p, score }) => {
      if (q.length && score === 0) return false;
      if (args.category && p.category.toLowerCase() !== args.category.toLowerCase()) return false;
      if (args.max_price !== undefined && p.price > args.max_price) return false;
      if (args.color && !p.colors.some((c) => c.toLowerCase() === args.color!.toLowerCase())) return false;
      if (args.size && !inStockSizes(stock, p, args.color).some((s) => s.toLowerCase() === args.size!.toLowerCase()))
        return false;
      return true;
    })
    .sort((a, b) => b.score - a.score || a.p.price - b.p.price)
    .slice(0, limit);

  return results.map(({ p }) => ({
    product_id: p.id,
    name: p.name,
    price: p.price,
    category: p.category,
    colors: p.colors,
    sizes_in_stock: inStockSizes(stock, p, args.color),
    final_sale: !!p.finalSale,
    summary: p.description,
  }));
}

export function productDetails(stock: Record<string, number>, productId: string) {
  const p = findProduct(productId);
  if (!p) return null;
  return {
    product_id: p.id,
    name: p.name,
    price: p.price,
    category: p.category,
    description: p.description,
    final_sale: !!p.finalSale,
    availability: p.colors.map((color) => ({
      color,
      sizes: p.sizes.map((size) => {
        const n = stock[variantKey(p.id, color, size)] ?? 0;
        return { size, status: n === 0 ? "out of stock" : n <= 2 ? `only ${n} left` : "in stock" };
      }),
    })),
  };
}

/* ---------------- Eligibility ---------------- */

/** What rules out both a return and an exchange, or null. */
function itemBlocker(order: Order, item: OrderItem, now: number): string | null {
  if (findProduct(item.productId)?.finalSale) return "Final-sale items can't be returned.";
  if (item.status !== "ok") return `This item already has a ${item.status.replace("_", " ")}.`;
  if (order.status === "processing") return "The order hasn't shipped yet; cancel it instead.";
  if (order.status === "cancelled") return "The order was cancelled.";
  if (order.status === "delivered" && order.deliveredAt) {
    const days = Math.floor((now - Date.parse(order.deliveredAt)) / DAY);
    if (days > RETURN_WINDOW_DAYS)
      return `It was delivered ${days} days ago, outside the ${RETURN_WINDOW_DAYS}-day return window.`;
  }
  return null;
}

/** Why an item can't be returned, or null if it can. */
export function returnBlocker(order: Order, item: OrderItem, now: number): string | null {
  return (
    itemBlocker(order, item, now) ??
    (order.status === "shipped" ? "It hasn't been delivered yet. It can be returned once it arrives." : null)
  );
}

/** Why an item can't be exchanged for anything at all, or null. Orders in transit can be exchanged. */
export function exchangeItemBlocker(order: Order, item: OrderItem, now: number): string | null {
  return itemBlocker(order, item, now)?.replace("be returned", "be exchanged") ?? null;
}

/** Why an item can't be exchanged for the given variant, or null if it can. */
export function exchangeBlocker(
  order: Order,
  item: OrderItem,
  color: string,
  size: string,
  stock: Record<string, number>,
  now: number,
): string | null {
  const base = exchangeItemBlocker(order, item, now);
  if (base) return base;
  const p = findProduct(item.productId)!;
  const c = p.colors.find((x) => x.toLowerCase() === color.toLowerCase());
  const s = p.sizes.find((x) => x.toLowerCase() === size.toLowerCase());
  if (!c) return `${p.name} doesn't come in ${color}. Colours: ${p.colors.join(", ")}.`;
  if (!s) return `${p.name} doesn't come in size ${size}. Sizes: ${p.sizes.join(", ")}.`;
  if (c === item.color && s === item.size) return "That's the same colour and size as the original.";
  if ((stock[variantKey(p.id, c, s)] ?? 0) <= 0) return `${p.name} in ${c}, size ${s} is out of stock.`;
  return null;
}

export function cancelBlocker(order: Order): string | null {
  if (order.status === "processing") return null;
  if (order.status === "cancelled") return "The order is already cancelled.";
  return `The order has already ${order.status === "shipped" ? "shipped" : "been delivered"}, so it can't be cancelled. A return is possible once it arrives.`;
}

/** The order as the agent sees it, with what's possible for each item spelled out. */
export function orderForAgent(order: Order, now: number) {
  return {
    order_number: order.number,
    status: order.status,
    placed_on: day(order.placedAt),
    shipped_on: day(order.shippedAt),
    delivered_on: day(order.deliveredAt),
    estimated_delivery: order.status === "shipped" ? day(order.eta) : undefined,
    carrier: order.carrier,
    tracking_number: order.tracking,
    total_usd: order.total,
    can_cancel: cancelBlocker(order) === null,
    cancel_blocked_because: cancelBlocker(order) ?? undefined,
    items: order.items.map((it) => {
      const noReturn = returnBlocker(order, it, now);
      const noExchange = exchangeItemBlocker(order, it, now);
      return {
        item_id: it.id,
        product_id: it.productId,
        name: it.name,
        color: it.color,
        size: it.size,
        price_usd: it.price,
        status: it.status,
        exchange_to: it.exchangeTo,
        can_return: noReturn === null,
        return_blocked_because: noReturn ?? undefined,
        can_exchange: noExchange === null,
        exchange_blocked_because: noExchange ?? undefined,
      };
    }),
  };
}

/* ---------------- Actions (run only after the customer confirms) ---------------- */

type Outcome = { ok: true; message: string } | { ok: false; message: string };

export function applyReturn(sb: Sandbox, p: ReturnPayload, now: number): Outcome {
  const order = myOrder(sb, p.orderNumber);
  if (!order) return { ok: false, message: `Order #${p.orderNumber} wasn't found.` };
  // An item listed twice is still one item, and one refund.
  const items = [...new Set(p.itemIds)].map((id) => order.items.find((it) => it.id === id));
  if (items.some((it) => !it)) return { ok: false, message: "One of those items isn't on the order." };
  for (const it of items as OrderItem[]) {
    const blocker = returnBlocker(order, it, now);
    if (blocker) return { ok: false, message: `${it.name}: ${blocker}` };
  }
  const refund = (items as OrderItem[]).reduce((s, it) => s + it.price * it.qty, 0);
  for (const it of items as OrderItem[]) it.status = "return_requested";
  return {
    ok: true,
    message: `Return started for ${(items as OrderItem[]).map((it) => it.name).join(" and ")}. A prepaid return label was emailed to ${sb.customer.email}. $${refund} will be refunded to the original payment method within 5 business days of the return arriving.`,
  };
}

export function applyExchange(sb: Sandbox, p: ExchangePayload, now: number): Outcome {
  const order = myOrder(sb, p.orderNumber);
  const item = order?.items.find((it) => it.id === p.itemId);
  if (!order || !item) return { ok: false, message: "That item wasn't found on the order." };
  const blocker = exchangeBlocker(order, item, p.color, p.size, sb.stock, now);
  if (blocker) return { ok: false, message: blocker };
  const product = findProduct(item.productId)!;
  const color = product.colors.find((c) => c.toLowerCase() === p.color.toLowerCase())!;
  const size = product.sizes.find((s) => s.toLowerCase() === p.size.toLowerCase())!;
  sb.stock[variantKey(product.id, color, size)] -= 1; // reserve the replacement
  item.status = "exchange_requested";
  item.exchangeTo = { color, size };
  return {
    ok: true,
    message: `Exchange started: ${item.name} in ${color}, size ${size} is reserved and ships as soon as the original is scanned by the carrier. A prepaid return label was emailed to ${sb.customer.email}.`,
  };
}

export function applyCancel(sb: Sandbox, p: CancelPayload): Outcome {
  const order = myOrder(sb, p.orderNumber);
  if (!order) return { ok: false, message: `Order #${p.orderNumber} wasn't found.` };
  const blocker = cancelBlocker(order);
  if (blocker) return { ok: false, message: blocker };
  order.status = "cancelled";
  for (const it of order.items) {
    it.status = "cancelled";
    sb.stock[variantKey(it.productId, it.color, it.size)] = (sb.stock[variantKey(it.productId, it.color, it.size)] ?? 0) + it.qty;
  }
  return {
    ok: true,
    message: `Order #${order.number} is cancelled. $${order.total} will be refunded to the original payment method within 3 business days.`,
  };
}
