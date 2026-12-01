import "server-only";
import type { ChatEvent } from "./agent/events";
import { recordDecision } from "./conversations";
import { updateSandbox } from "./sandbox";
import { decide, type Decision } from "./store/decide";

/** Answers a proposed action for a visitor and records it in the chat it came from. */
export async function decideForVisitor(visitor: string, proposalId: string, decision: Decision) {
  const now = Date.now();
  const { sb, value } = await updateSandbox(visitor, (s) => decide(s, proposalId, decision, now));
  if (value.kind !== "answered") return { sb, value, event: null };

  const { proposal, ok, text } = value;
  const event: ChatEvent = {
    type: "action",
    id: crypto.randomUUID().slice(0, 8),
    proposalId: proposal.id,
    ok,
    declined: decision === "decline",
    text,
  };
  await recordDecision(
    visitor,
    proposal.conversationId,
    event,
    `[Store update] The customer ${decision === "confirm" ? "confirmed" : "declined"} request ${proposal.id} (${proposal.title}). Result: ${text}`,
  );
  return { sb, value, event };
}
