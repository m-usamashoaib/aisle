import "server-only";
import { config } from "./config";
import { collections } from "./db";
import { casUpdate, type Change, type SandboxIO, type SandboxStore } from "./store/cas";
import { seedSandbox } from "./store/seed";
import type { PublicSandbox, Sandbox } from "./store/types";

/** The visitor's copy of the demo store, created on first use. */
export async function getSandbox(visitor: string): Promise<Sandbox> {
  const { sandboxes } = await collections();
  const existing = await sandboxes.findOne({ _id: visitor });
  if (existing) return existing;
  const fresh = seedSandbox(visitor, Date.now(), config.retentionHours);
  // Two first requests can race; whichever insert wins is the sandbox both use.
  await sandboxes.updateOne({ _id: visitor }, { $setOnInsert: fresh }, { upsert: true }).catch((err: { code?: number }) => {
    if (err.code !== 11000) throw err;
  });
  return (await sandboxes.findOne({ _id: visitor }))!;
}

function mongoIO(visitor: string): SandboxIO {
  return {
    load: () => getSandbox(visitor),
    swap: async (next, expected) => {
      const { sandboxes } = await collections();
      const { orders, stock, proposals, tickets, activity, version } = next;
      const res = await sandboxes.updateOne(
        // null also matches stores saved before versions existed.
        { _id: visitor, version: (expected ?? null) as number },
        { $set: { orders, stock, proposals, tickets, activity: activity.slice(-100), version } },
      );
      return res.matchedCount === 1;
    },
  };
}

/** Changes the visitor's store atomically. See casUpdate. */
export function updateSandbox<T>(visitor: string, change: (sb: Sandbox) => Change<T>) {
  return casUpdate(mongoIO(visitor), change);
}

export function sandboxStore(visitor: string): SandboxStore {
  return {
    read: () => getSandbox(visitor),
    update: async (change) => (await updateSandbox(visitor, change)).value,
  };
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
    version: sb.version ?? 0,
    customer: sb.customer,
    orders: sb.orders.filter((o) => o.customer === "you"),
    proposals: sb.proposals,
    tickets: sb.tickets,
    activity: sb.activity,
  };
}
