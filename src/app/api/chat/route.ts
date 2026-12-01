import { z } from "zod";
import type { ChatEvent, StreamMessage } from "@/lib/agent/events";
import { runAgent } from "@/lib/agent/run";
import { abandonTurn, appendEvent, claimTurn, finishTurn, startConversation, type Turn } from "@/lib/conversations";
import { friendlyError } from "@/lib/gemini";
import { consume, LimitError } from "@/lib/limits";
import { getSandbox, publicSandbox, sandboxStore } from "@/lib/sandbox";
import { visitorId } from "@/lib/visitor";

export const maxDuration = 60;

const Body = z.object({
  message: z.string().trim().min(1).max(1000),
  conversationId: z.string().uuid().optional(),
});

const uid = () => crypto.randomUUID().slice(0, 8);

export async function POST(request: Request) {
  const visitor = await visitorId();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Send a message of up to 1,000 characters." }, { status: 400 });
  const { message, conversationId } = parsed.data;

  const claimed = conversationId ? await claimTurn(visitor, conversationId) : null;
  if (claimed === "busy")
    return Response.json({ error: "The assistant is still answering your last message. Give it a moment." }, { status: 409 });

  let turn: Turn;
  try {
    await consume("message", visitor);
    turn = claimed ?? (await startConversation(visitor));
  } catch (err) {
    if (claimed) await abandonTurn(claimed);
    if (err instanceof LimitError) return Response.json({ error: err.message }, { status: 429 });
    throw err;
  }
  const { conversation } = turn;

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (m: StreamMessage) => {
        try {
          controller.enqueue(encoder.encode(JSON.stringify(m) + "\n"));
        } catch {
          // The visitor closed the tab; keep going so the conversation is still saved.
        }
      };
      const history = [...conversation.history];
      const usage = { ...conversation.usage };
      const usedNotes = conversation.notes;
      try {
        await appendEvent(conversation._id, { type: "user", id: uid(), text: message, at: new Date().toISOString() });
        const stream = runAgent({
          store: sandboxStore(visitor),
          conversationId: conversation._id,
          history,
          usage,
          // Tell the model what the customer confirmed or declined since their last message.
          userParts: [...usedNotes.map((text) => ({ text })), { text: message }],
        });
        for await (const m of stream) {
          // Saved before it's shown: anything on screen can already be acted on.
          if (m.type === "event") await appendEvent(conversation._id, m.event);
          send(m);
        }
        await finishTurn(turn, { history, usedNotes, usage });
      } catch (err) {
        // A half-finished turn (say, a function call with no response) would break the next
        // request, so its history isn't saved and its notes are kept for the next message.
        const { message: text } = friendlyError(err);
        const event: ChatEvent = { type: "assistant", id: uid(), text };
        await Promise.allSettled([appendEvent(conversation._id, event), abandonTurn(turn, usage)]);
        send({ type: "error", message: text });
      }
      try {
        send({ type: "state", sandbox: publicSandbox(await getSandbox(visitor)) });
      } catch (err) {
        console.error(err);
      }
      send({ type: "done", conversationId: conversation._id });
      try {
        controller.close();
      } catch {}
    },
  });

  return new Response(body, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
