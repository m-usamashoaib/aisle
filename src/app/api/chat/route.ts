import { z } from "zod";
import type { ChatEvent, StreamMessage } from "@/lib/agent/events";
import { runAgent } from "@/lib/agent/run";
import { findConversation, newConversation, saveConversation } from "@/lib/conversations";
import { friendlyError } from "@/lib/gemini";
import { consume, LimitError } from "@/lib/limits";
import { getSandbox, publicSandbox, saveSandbox } from "@/lib/sandbox";
import { visitorId } from "@/lib/visitor";

export const maxDuration = 60;

const Body = z.object({
  message: z.string().trim().min(1).max(1000),
  conversationId: z.string().uuid().optional(),
});

export async function POST(request: Request) {
  const visitor = await visitorId();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Send a message of up to 1,000 characters." }, { status: 400 });
  const { message, conversationId } = parsed.data;

  try {
    await consume("message", visitor);
  } catch (err) {
    if (err instanceof LimitError) return Response.json({ error: err.message }, { status: 429 });
    throw err;
  }

  const sb = await getSandbox(visitor);
  const conversation =
    (conversationId && (await findConversation(visitor, conversationId))) || newConversation(visitor);

  const userEvent: ChatEvent = { type: "user", id: crypto.randomUUID().slice(0, 8), text: message, at: new Date().toISOString() };
  conversation.events.push(userEvent);
  // Tell the model what the customer confirmed or declined since their last message.
  const notes = conversation.notes;
  const userParts = [...notes.map((text) => ({ text })), { text: message }];
  conversation.notes = [];
  const historyLength = conversation.history.length;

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
      try {
        for await (const m of runAgent({ sb, conversation, userParts })) send(m);
      } catch (err) {
        // A half-finished turn (say, a function call with no response) would break the
        // next request, so drop this turn from the model's history and keep the notes.
        conversation.history.length = historyLength;
        conversation.notes = notes;
        const { message: text } = friendlyError(err);
        conversation.events.push({ type: "assistant", id: crypto.randomUUID().slice(0, 8), text });
        send({ type: "error", message: text });
      }
      await Promise.all([saveSandbox(sb), saveConversation(conversation)]);
      send({ type: "state", sandbox: publicSandbox(sb) });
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
