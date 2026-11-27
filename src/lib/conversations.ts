import "server-only";
import { config } from "./config";
import { collections, type Conversation } from "./db";

export function newConversation(visitor: string): Conversation {
  const now = new Date();
  return {
    _id: crypto.randomUUID(),
    visitor,
    history: [],
    events: [],
    notes: [],
    usage: { modelCalls: 0, inputTokens: 0, outputTokens: 0 },
    createdAt: now,
    updatedAt: now,
    expiresAt: new Date(now.getTime() + config.retentionHours * 60 * 60 * 1000),
  };
}

/** A conversation the visitor owns, or null. */
export async function findConversation(visitor: string, id: string): Promise<Conversation | null> {
  const { conversations } = await collections();
  return conversations.findOne({ _id: id, visitor });
}

export async function latestConversation(visitor: string): Promise<Conversation | null> {
  const { conversations } = await collections();
  return conversations.findOne({ visitor }, { sort: { updatedAt: -1 } });
}

export async function saveConversation(c: Conversation): Promise<void> {
  const { conversations } = await collections();
  c.updatedAt = new Date();
  await conversations.replaceOne({ _id: c._id }, c, { upsert: true });
}
