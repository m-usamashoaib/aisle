import "server-only";
import type { Content } from "@google/genai";
import { MongoClient, type Db } from "mongodb";
import type { ChatEvent } from "./agent/events";
import { config } from "./config";
import type { Sandbox } from "./store/types";

export type Conversation = {
  _id: string;
  visitor: string;
  /** Exactly what the model saw, including function calls, results and thought signatures. */
  history: Content[];
  /** What the customer saw, for restoring the chat and for the store-owner view. */
  events: ChatEvent[];
  /** [Store update] notes about confirmed or declined actions, sent with the next customer message. */
  notes: string[];
  usage: { modelCalls: number; inputTokens: number; outputTokens: number };
  /** Set while a reply is being written, so only one message is answered at a time. */
  busy?: { token: string; until: Date };
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
};

export type UsageRecord = {
  _id: string; // "<yyyy-mm-dd>:<kind>:<visitor|global>"
  count: number;
  expiresAt: Date;
};

const globalForMongo = globalThis as unknown as { _aisleMongo?: Promise<MongoClient> };

function client(): Promise<MongoClient> {
  // Reuse one connection across hot reloads and warm serverless invocations.
  globalForMongo._aisleMongo ??= new MongoClient(config.mongoUri, { appName: "aisle", maxPoolSize: 5 }).connect();
  return globalForMongo._aisleMongo;
}

export async function db(): Promise<Db> {
  return (await client()).db(config.dbName);
}

export async function collections() {
  const d = await db();
  return {
    sandboxes: d.collection<Sandbox>("sandboxes"),
    conversations: d.collection<Conversation>("conversations"),
    usage: d.collection<UsageRecord>("usage"),
  };
}
