import { z } from "zod";
import type { ChatEvent } from "@/lib/agent/events";
import { findConversation, saveConversation } from "@/lib/conversations";
import { getSandbox, logActivity, publicSandbox, saveSandbox } from "@/lib/sandbox";
import { applyCancel, applyExchange, applyReturn } from "@/lib/store/rules";
import { visitorId } from "@/lib/visitor";

const Body = z.object({ decision: z.enum(["confirm", "decline"]) });

/**
 * The customer's answer to a proposed return, exchange or cancellation. This is the
 * only place those actions run, and it re-checks the store rules at that moment.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/actions/[id]">) {
  const { id } = await ctx.params;
  const visitor = await visitorId();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose confirm or decline." }, { status: 400 });

  const sb = await getSandbox(visitor);
  const proposal = sb.proposals.find((p) => p.id === id);
  if (!proposal) return Response.json({ error: "That request wasn't found." }, { status: 404 });
  if (proposal.status !== "pending")
    return Response.json({ error: "That request was already answered.", sandbox: publicSandbox(sb) }, { status: 409 });

  const now = Date.now();
  let ok = true;
  let text: string;
  if (parsed.data.decision === "decline") {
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
  logActivity(sb, `Customer ${parsed.data.decision === "confirm" ? "confirmed" : "declined"}: ${proposal.title}.${ok ? "" : " It failed the store rules."}`);

  const declined = parsed.data.decision === "decline";
  const event: ChatEvent = { type: "action", id: crypto.randomUUID().slice(0, 8), proposalId: proposal.id, ok, declined, text };
  const conversation = await findConversation(visitor, proposal.conversationId);
  if (conversation) {
    conversation.events.push(event);
    conversation.notes.push(
      `[Store update] The customer ${parsed.data.decision === "confirm" ? "confirmed" : "declined"} request ${proposal.id} (${proposal.title}). Result: ${text}`,
    );
  }

  await Promise.all([saveSandbox(sb), conversation ? saveConversation(conversation) : null]);
  return Response.json({ event, proposal, sandbox: publicSandbox(sb) });
}
