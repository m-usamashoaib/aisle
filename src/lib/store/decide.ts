import type { Change } from "./cas";
import { applyCancel, applyExchange, applyReturn } from "./rules";
import type { Proposal, Sandbox } from "./types";

export type Decision = "confirm" | "decline";

export type DecisionResult =
  | { kind: "not_found" }
  | { kind: "already_answered"; proposal: Proposal }
  | { kind: "answered"; proposal: Proposal; ok: boolean; text: string };

/**
 * The customer's answer to a proposed action, as a change for casUpdate. The "still
 * pending" check, the store rules and the action are saved together or not at all, so
 * a request is answered exactly once however many times the button is pressed.
 */
export function decide(sb: Sandbox, proposalId: string, decision: Decision, now: number): Change<DecisionResult> {
  const proposal = sb.proposals.find((p) => p.id === proposalId);
  if (!proposal) return { save: false, value: { kind: "not_found" } };
  if (proposal.status !== "pending") return { save: false, value: { kind: "already_answered", proposal } };

  let ok = true;
  let text: string;
  if (decision === "decline") {
    proposal.status = "declined";
    text = "You declined this request, so nothing was changed.";
  } else {
    const outcome =
      proposal.kind === "return"
        ? applyReturn(sb, proposal.payload, now)
        : proposal.kind === "exchange"
          ? applyExchange(sb, proposal.payload, now)
          : applyCancel(sb, proposal.payload);
    ok = outcome.ok;
    proposal.status = outcome.ok ? "confirmed" : "failed";
    text = outcome.ok ? outcome.message : `This couldn't be completed: ${outcome.message}`;
  }
  proposal.result = text;
  proposal.resolvedAt = new Date(now).toISOString();
  sb.activity.push({
    at: proposal.resolvedAt,
    text: `Customer ${decision === "confirm" ? "confirmed" : "declined"}: ${proposal.title}.${ok ? "" : " It failed the store rules."}`,
  });
  return { save: true, value: { kind: "answered", proposal, ok, text } };
}
