// Shapes of one visitor's sandboxed copy of the store: their orders, stock levels,
// pending actions and support tickets. Shared by the server and the UI.

export type ItemStatus = "ok" | "return_requested" | "exchange_requested" | "cancelled";

export type OrderItem = {
  /** Line id, e.g. "1042-1". */
  id: string;
  productId: string;
  name: string;
  color: string;
  size: string;
  qty: number;
  price: number;
  status: ItemStatus;
  exchangeTo?: { color: string; size: string };
};

export type OrderStatus = "processing" | "shipped" | "delivered" | "cancelled";

export type Order = {
  number: string;
  /** "you" is the signed-in demo customer; anything else belongs to someone else. */
  customer: string;
  status: OrderStatus;
  placedAt: string;
  shippedAt?: string;
  deliveredAt?: string;
  eta?: string;
  carrier?: string;
  tracking?: string;
  items: OrderItem[];
  total: number;
};

export type ActionKind = "return" | "exchange" | "cancel";

export type ReturnPayload = { orderNumber: string; itemIds: string[]; reason: string };
export type ExchangePayload = { orderNumber: string; itemId: string; color: string; size: string; reason?: string };
export type CancelPayload = { orderNumber: string; reason?: string };

export type Proposal =
  | ProposalBase<"return", ReturnPayload>
  | ProposalBase<"exchange", ExchangePayload>
  | ProposalBase<"cancel", CancelPayload>;

type ProposalBase<K extends ActionKind, P> = {
  id: string;
  kind: K;
  payload: P;
  /** One-line description shown on the confirmation card. */
  title: string;
  details: string[];
  status: "pending" | "confirmed" | "declined" | "failed";
  result?: string;
  conversationId: string;
  createdAt: string;
  resolvedAt?: string;
};

export type Ticket = {
  id: string;
  reason: string;
  summary: string;
  conversationId: string;
  createdAt: string;
};

export type Activity = { at: string; text: string };

export type Sandbox = {
  _id: string; // visitor id
  /** Increases with every saved change; see store/cas.ts. */
  version: number;
  customer: { name: string; email: string };
  orders: Order[];
  stock: Record<string, number>;
  proposals: Proposal[];
  tickets: Ticket[];
  activity: Activity[];
  createdAt: Date;
  expiresAt: Date;
};

/** What the browser receives: no stock table, no other customers' orders. */
export type PublicSandbox = {
  /** Lets the browser ignore a copy older than the one it has. */
  version: number;
  customer: Sandbox["customer"];
  orders: Order[];
  proposals: Proposal[];
  tickets: Ticket[];
  activity: Activity[];
};
