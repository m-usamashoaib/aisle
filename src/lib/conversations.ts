import "server-only";
import type { Content } from "@google/genai";
import type { ChatEvent } from "./agent/events";
import { config } from "./config";
import { collections, type Conversation } from "./db";

/** Longer than a chat request may run (maxDuration), so only a dead request's lock expires. */
const TURN_LOCK_MS = 70_000;

const newLock = () => ({ token: crypto.randomUUID(), until: new Date(Date.now() + TURN_LOCK_MS) });

export type Turn = { conversation: Conversation; token: string };

/**
 * Reserves a conversation for one customer message, so two messages sent at once can't
 * overwrite each other's history. Returns "busy" while another reply is in progress, and
 * null if the visitor has no such conversation.
 */
export async function claimTurn(visitor: string, id: string): Promise<Turn | "busy" | null> {
  const { conversations } = await collections();
  const lock = newLock();
  const conversation = await conversations.findOneAndUpdate(
    { _id: id, visitor, $or: [{ busy: { $exists: false } }, { "busy.until": { $lt: new Date() } }] },
    { $set: { busy: lock } },
    { returnDocument: "after" },
  );
  if (conversation) return { conversation, token: lock.token };
  return (await conversations.findOne({ _id: id, visitor }, { projection: { _id: 1 } })) ? "busy" : null;
}

/** A new conversation, already reserved for its first message. */
export async function startConversation(visitor: string): Promise<Turn> {
  const { conversations } = await collections();
  const now = new Date();
  const lock = newLock();
  const conversation: Conversation = {
    _id: crypto.randomUUID(),
    visitor,
    history: [],
    events: [],
    notes: [],
    usage: { modelCalls: 0, inputTokens: 0, outputTokens: 0 },
    busy: lock,
    createdAt: now,
    updatedAt: now,
    expiresAt: new Date(now.getTime() + config.retentionHours * 60 * 60 * 1000),
  };
  await conversations.insertOne(conversation);
  return { conversation, token: lock.token };
}

/** Adds one line to the transcript as it happens, without touching anything else. */
export async function appendEvent(id: string, event: ChatEvent): Promise<void> {
  const { conversations } = await collections();
  await conversations.updateOne({ _id: id }, { $push: { events: event }, $set: { updatedAt: new Date() } });
}

/**
 * Saves a finished turn and releases the conversation. Only the notes this turn used are
 * removed: one added by a Confirm pressed during the reply waits for the next message.
 */
export async function finishTurn(
  turn: Turn,
  result: { history: Content[]; usedNotes: string[]; usage: Conversation["usage"] },
): Promise<void> {
  const { conversations } = await collections();
  await conversations.updateOne(
    { _id: turn.conversation._id, "busy.token": turn.token },
    {
      $set: { history: result.history, usage: result.usage, updatedAt: new Date() },
      $pull: { notes: { $in: result.usedNotes } },
      $unset: { busy: "" },
    },
  );
}

/** Releases the conversation after a failed turn, leaving its history and notes as they were. */
export async function abandonTurn(turn: Turn, usage?: Conversation["usage"]): Promise<void> {
  const { conversations } = await collections();
  await conversations.updateOne(
    { _id: turn.conversation._id, "busy.token": turn.token },
    { $unset: { busy: "" }, ...(usage ? { $set: { usage } } : {}) },
  );
}

/** Records the customer's decision in the transcript and leaves a note for the agent's next turn. */
export async function recordDecision(visitor: string, id: string, event: ChatEvent, note: string): Promise<void> {
  const { conversations } = await collections();
  await conversations.updateOne({ _id: id, visitor }, { $push: { events: event, notes: note }, $set: { updatedAt: new Date() } });
}

export async function latestConversation(visitor: string): Promise<Conversation | null> {
  const { conversations } = await collections();
  return conversations.findOne({ visitor }, { sort: { updatedAt: -1 } });
}
