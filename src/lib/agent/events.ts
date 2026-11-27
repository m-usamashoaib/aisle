// What the customer sees in the chat, shared by the server and the browser.

import type { Proposal, PublicSandbox, Ticket } from "../store/types";

export type ChatEvent =
  | { type: "user"; id: string; text: string; at: string }
  | { type: "assistant"; id: string; text: string }
  | { type: "tool"; id: string; name: string; args: Record<string, unknown>; ok: boolean; summary: string }
  /** A return, exchange or cancellation waiting for the customer to confirm or decline. */
  | { type: "proposal"; id: string; proposalId: string }
  | { type: "handoff"; id: string; ticket: Ticket }
  /** The outcome after the customer pressed Confirm or Decline. */
  | { type: "action"; id: string; proposalId: string; ok: boolean; declined?: boolean; text: string };

/** One line of the NDJSON stream from /api/chat. */
export type StreamMessage =
  | { type: "event"; event: ChatEvent; proposal?: Proposal }
  | { type: "delta"; id: string; text: string }
  | { type: "state"; sandbox: PublicSandbox }
  | { type: "done"; conversationId: string }
  | { type: "error"; message: string };
