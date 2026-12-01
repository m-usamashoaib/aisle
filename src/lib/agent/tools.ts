import "server-only";
import type { FunctionDeclaration } from "@google/genai";
import { z } from "zod";
import { findProduct } from "../store/catalog";
import { POLICIES, POLICY_TOPICS } from "../store/policies";
import {
  cancelBlocker,
  exchangeBlocker,
  myOrder,
  orderForAgent,
  productDetails,
  returnBlocker,
  searchProducts,
} from "../store/rules";
import type { Proposal, Sandbox, Ticket } from "../store/types";

export type ToolContext = { sb: Sandbox; now: number; conversationId: string };

/** What a tool hands back: a JSON result for the model, a line for the chat, and anything it created. */
export type ToolOutcome = {
  result: Record<string, unknown>;
  ok: boolean;
  summary: string;
  proposal?: Proposal;
  ticket?: Ticket;
};

const shortId = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
const notFound = (n: string): ToolOutcome => ({
  result: { error: `No order #${n} on this customer's account.` },
  ok: false,
  summary: `#${n} not on this account`,
});

/** Every write tool ends here: it records what would happen, and the customer decides. */
function propose(ctx: ToolContext, p: Omit<Proposal, "id" | "status" | "conversationId" | "createdAt">): ToolOutcome {
  // A newer request for the same order replaces one the customer hasn't answered yet.
  for (const old of ctx.sb.proposals) {
    if (old.status === "pending" && old.payload.orderNumber === p.payload.orderNumber && old.kind === p.kind) {
      old.status = "declined";
      old.result = "Replaced by a newer request.";
    }
  }
  const proposal = {
    ...p,
    id: shortId("ACT"),
    status: "pending",
    conversationId: ctx.conversationId,
    createdAt: new Date(ctx.now).toISOString(),
  } as Proposal;
  ctx.sb.proposals.push(proposal);
  return {
    result: {
      status: "awaiting_customer_confirmation",
      request_id: proposal.id,
      note: "Nothing has changed yet. The customer now sees Confirm and Decline buttons for this request.",
    },
    ok: true,
    summary: "Waiting for your confirmation",
    proposal,
  };
}

type Tool<S extends z.ZodType> = {
  description: string;
  schema: S;
  /** Adds something to the store (a pending request or a ticket), so it must run inside an atomic update. */
  writes?: boolean;
  run: (args: z.infer<S>, ctx: ToolContext) => ToolOutcome;
};
const tool = <S extends z.ZodType>(t: Tool<S>) => t;

const orderNumber = z.string().describe('The order number, e.g. "1042".');

export const TOOLS = {
  search_products: tool({
    description:
      "Search the store's catalog. Use for any question about what the store sells, prices, colours or what's in stock. Returns up to 5 matches with the sizes currently in stock.",
    schema: z.object({
      query: z.string().describe('Keywords, e.g. "waterproof jacket" or "merino".'),
      category: z.enum(["Jackets", "Tops", "Bottoms", "Knitwear", "Accessories"]).optional(),
      max_price: z.number().min(0).optional().describe("Maximum price in USD."),
      size: z.string().optional().describe("Only products with this size in stock."),
      color: z.string().optional(),
    }),
    run: (args, { sb }) => {
      const results = searchProducts(sb.stock, args);
      return {
        result: { results },
        ok: true,
        summary: results.length ? `${results.length} match${results.length === 1 ? "" : "es"}` : "no matches",
      };
    },
  }),

  get_product: tool({
    description: "Full details of one product, including stock for every colour and size.",
    schema: z.object({ product_id: z.string() }),
    run: ({ product_id }, { sb }) => {
      const details = productDetails(sb.stock, product_id);
      return details
        ? { result: details, ok: true, summary: details.name }
        : { result: { error: "Unknown product_id. Use search_products to find it." }, ok: false, summary: "unknown product" };
    },
  }),

  list_my_orders: tool({
    description: "List the signed-in customer's orders, newest first, with status and items.",
    schema: z.object({}),
    run: (_args, { sb, now }) => {
      const orders = sb.orders.filter((o) => o.customer === "you").map((o) => orderForAgent(o, now));
      return { result: { orders }, ok: true, summary: `${orders.length} orders` };
    },
  }),

  get_order: tool({
    description:
      "Look up one of the customer's orders: status, delivery dates, tracking, items, and whether each item can be cancelled, returned or exchanged (and why not).",
    schema: z.object({ order_number: orderNumber }),
    run: ({ order_number }, { sb, now }) => {
      const order = myOrder(sb, order_number);
      if (!order) return notFound(order_number);
      return { result: orderForAgent(order, now), ok: true, summary: `#${order.number}: ${order.status}` };
    },
  }),

  get_policy: tool({
    description: "The store's official policy text on a topic. Quote or summarise it; don't invent policy.",
    schema: z.object({ topic: z.enum(POLICY_TOPICS) }),
    run: ({ topic }) => ({ result: { topic, policy: POLICIES[topic] }, ok: true, summary: topic }),
  }),

  request_return: tool({
    description:
      "Ask to return items for a refund. This does NOT return anything by itself: it shows the customer a Confirm button. Only call it once you know the order and which items.",
    schema: z.object({
      order_number: orderNumber,
      item_ids: z.array(z.string()).min(1).describe('Item ids from get_order, e.g. ["1038-1"].'),
      reason: z.string().describe("The customer's reason, in a few words."),
    }),
    writes: true,
    run: ({ order_number, item_ids: ids, reason }, ctx) => {
      const item_ids = [...new Set(ids)];
      const order = myOrder(ctx.sb, order_number);
      if (!order) return notFound(order_number);
      const items = item_ids.map((id) => order.items.find((it) => it.id === id));
      if (items.some((it) => !it))
        return { result: { error: "Unknown item_id. Use get_order to see the item ids." }, ok: false, summary: "unknown item" };
      for (const it of items) {
        const blocker = returnBlocker(order, it!, ctx.now);
        if (blocker) return { result: { error: `${it!.name}: ${blocker}` }, ok: false, summary: "not eligible" };
      }
      const refund = items.reduce((s, it) => s + it!.price * it!.qty, 0);
      return propose(ctx, {
        kind: "return",
        payload: { orderNumber: order.number, itemIds: item_ids, reason },
        title: `Return ${items.length === 1 ? items[0]!.name : `${items.length} items`} from order #${order.number}`,
        details: [
          ...items.map((it) => `${it!.name} (${it!.color}, ${it!.size}): $${it!.price}`),
          `Refund: $${refund} to your original payment method`,
          "Free prepaid return label by email",
        ],
      });
    },
  }),

  request_exchange: tool({
    description:
      "Ask to exchange an item for a different size and/or colour of the same product. Shows the customer a Confirm button; nothing changes until they press it. Check stock first with get_product.",
    schema: z.object({
      order_number: orderNumber,
      item_id: z.string().describe('Item id from get_order, e.g. "1042-1".'),
      new_color: z.string().describe("Colour of the replacement (the current colour if unchanged)."),
      new_size: z.string().describe("Size of the replacement (the current size if unchanged)."),
      reason: z.string().optional(),
    }),
    writes: true,
    run: ({ order_number, item_id, new_color, new_size, reason }, ctx) => {
      const order = myOrder(ctx.sb, order_number);
      if (!order) return notFound(order_number);
      const item = order.items.find((it) => it.id === item_id);
      if (!item) return { result: { error: "Unknown item_id. Use get_order to see the item ids." }, ok: false, summary: "unknown item" };
      const blocker = exchangeBlocker(order, item, new_color, new_size, ctx.sb.stock, ctx.now);
      if (blocker) return { result: { error: blocker }, ok: false, summary: "not possible" };
      const p = findProduct(item.productId)!;
      const color = p.colors.find((c) => c.toLowerCase() === new_color.toLowerCase())!;
      const size = p.sizes.find((s) => s.toLowerCase() === new_size.toLowerCase())!;
      return propose(ctx, {
        kind: "exchange",
        payload: { orderNumber: order.number, itemId: item.id, color, size, reason },
        title: `Exchange ${item.name} on order #${order.number}`,
        details: [
          `From: ${item.color}, size ${item.size}`,
          `To: ${color}, size ${size} (in stock, reserved when you confirm)`,
          "No price difference",
          "Free prepaid return label by email",
        ],
      });
    },
  }),

  cancel_order: tool({
    description: "Ask to cancel an order that hasn't shipped. Shows the customer a Confirm button; nothing changes until they press it.",
    schema: z.object({ order_number: orderNumber, reason: z.string().optional() }),
    writes: true,
    run: ({ order_number, reason }, ctx) => {
      const order = myOrder(ctx.sb, order_number);
      if (!order) return notFound(order_number);
      const blocker = cancelBlocker(order);
      if (blocker) return { result: { error: blocker }, ok: false, summary: "can't cancel" };
      return propose(ctx, {
        kind: "cancel",
        payload: { orderNumber: order.number, reason },
        title: `Cancel order #${order.number}`,
        details: [...order.items.map((it) => `${it.name} (${it.color}, ${it.size})`), `Refund: $${order.total}`],
      });
    },
  }),

  hand_off_to_human: tool({
    description:
      "Open a ticket for a human teammate. Use when the customer asks for a person, reports a damaged, wrong or missing item, has a billing problem, is still unhappy after you've tried, or needs something your tools can't do.",
    schema: z.object({
      reason: z.enum(["customer_request", "damaged_or_wrong_item", "missing_package", "billing", "unresolved", "other"]),
      summary: z.string().describe("Two or three sentences a teammate can act on without reading the chat: order numbers, what's wrong, what was tried."),
    }),
    writes: true,
    run: ({ reason, summary }, ctx) => {
      const ticket: Ticket = {
        id: shortId("T"),
        reason,
        summary,
        conversationId: ctx.conversationId,
        createdAt: new Date(ctx.now).toISOString(),
      };
      ctx.sb.tickets.push(ticket);
      return {
        result: { ticket_id: ticket.id, reply_expected: "by email within one business day" },
        ok: true,
        summary: `ticket ${ticket.id}`,
        ticket,
      };
    },
  }),
};

export type ToolName = keyof typeof TOOLS;

/** The tools in the shape Gemini's function calling expects. */
export const FUNCTION_DECLARATIONS: FunctionDeclaration[] = Object.entries(TOOLS).map(([name, t]) => {
  const schema = z.toJSONSchema(t.schema) as Record<string, unknown>;
  delete schema.$schema;
  const hasParams = Object.keys((schema.properties as object) ?? {}).length > 0;
  return { name, description: t.description, ...(hasParams ? { parametersJsonSchema: schema } : {}) };
});

export function isWriteTool(name: string): boolean {
  return Boolean((TOOLS[name as ToolName] as Tool<z.ZodType> | undefined)?.writes);
}

/** Runs one function call from the model, validating its arguments first. */
export function runTool(name: string, rawArgs: unknown, ctx: ToolContext): ToolOutcome {
  const t = TOOLS[name as ToolName] as Tool<z.ZodType> | undefined;
  if (!t) return { result: { error: `There is no tool called ${name}.` }, ok: false, summary: "unknown tool" };
  const parsed = t.schema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    return {
      result: { error: `Invalid arguments: ${z.prettifyError(parsed.error)}` },
      ok: false,
      summary: "invalid arguments",
    };
  }
  return t.run(parsed.data, ctx);
}
