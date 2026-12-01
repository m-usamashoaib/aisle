import { z } from "zod";
import { decideForVisitor } from "@/lib/decisions";
import { publicSandbox } from "@/lib/sandbox";
import { visitorId } from "@/lib/visitor";

const Body = z.object({ decision: z.enum(["confirm", "decline"]) });

/**
 * The customer's answer to a proposed return, exchange or cancellation. This is the
 * only place those actions run. The rules are re-checked at that moment, and each
 * request is answered exactly once (see store/decide.ts and store/cas.ts).
 */
export async function POST(request: Request, ctx: RouteContext<"/api/actions/[id]">) {
  const { id } = await ctx.params;
  const visitor = await visitorId();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Choose confirm or decline." }, { status: 400 });

  const { sb, value, event } = await decideForVisitor(visitor, id, parsed.data.decision);
  if (value.kind === "not_found") return Response.json({ error: "That request wasn't found." }, { status: 404 });
  if (value.kind === "already_answered")
    return Response.json({ error: "That request was already answered.", sandbox: publicSandbox(sb) }, { status: 409 });
  return Response.json({ event, proposal: value.proposal, sandbox: publicSandbox(sb) });
}
