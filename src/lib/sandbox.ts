import "server-only";
import { config } from "./config";
import { collections } from "./db";
import { seedSandbox } from "./store/seed";
import type { PublicSandbox, Sandbox } from "./store/types";

/** The visitor's copy of the demo store, created on first use. */
export async function getSandbox(visitor: string): Promise<Sandbox> {
  const { sandboxes } = await collections();
  const existing = await sandboxes.findOne({ _id: visitor });
  if (existing) return existing;
  const fresh = seedSandbox(visitor, Date.now(), config.retentionHours);
  // Two first requests can race; whichever insert wins is the sandbox both use.
  await sandboxes.updateOne({ _id: visitor }, { $setOnInsert: fresh }, { upsert: true });
  return (await sandboxes.findOne({ _id: visitor }))!;
}

export async function saveSandbox(sb: Sandbox): Promise<void> {
  const { sandboxes } = await collections();
  const { orders, stock, proposals, tickets, activity } = sb;
  await sandboxes.updateOne({ _id: sb._id }, { $set: { orders, stock, proposals, tickets, activity: activity.slice(-100) } });
}

/** Starts the demo over: a fresh store and no past conversations. */
export async function resetSandbox(visitor: string): Promise<Sandbox> {
  const { sandboxes, conversations } = await collections();
  const fresh = seedSandbox(visitor, Date.now(), config.retentionHours);
  await sandboxes.replaceOne({ _id: visitor }, fresh, { upsert: true });
  await conversations.deleteMany({ visitor });
  return fresh;
}

export function publicSandbox(sb: Sandbox): PublicSandbox {
  return {
    customer: sb.customer,
    orders: sb.orders.filter((o) => o.customer === "you"),
    proposals: sb.proposals,
    tickets: sb.tickets,
    activity: sb.activity,
  };
}

export function logActivity(sb: Sandbox, text: string) {
  sb.activity.push({ at: new Date().toISOString(), text });
}
