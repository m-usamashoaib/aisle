import { collections } from "@/lib/db";
import { latestConversation } from "@/lib/conversations";
import { getSandbox, publicSandbox, resetSandbox } from "@/lib/sandbox";
import { visitorId } from "@/lib/visitor";

/** The visitor's demo store and their latest chat, to restore the page. Add ?all=1 for the store-owner view. */
export async function GET(request: Request) {
  const visitor = await visitorId();
  const sb = await getSandbox(visitor);

  if (new URL(request.url).searchParams.get("all")) {
    const { conversations } = await collections();
    const list = await conversations
      .find({ visitor }, { projection: { history: 0, notes: 0 }, sort: { updatedAt: -1 } })
      .toArray();
    return Response.json({
      sandbox: publicSandbox(sb),
      conversations: list.map(({ _id, events, usage, createdAt, updatedAt }) => ({ id: _id, events, usage, createdAt, updatedAt })),
    });
  }

  const latest = await latestConversation(visitor);
  return Response.json({
    sandbox: publicSandbox(sb),
    conversation: latest ? { id: latest._id, events: latest.events } : null,
  });
}

/** Starts the demo over with a fresh store and no chats. */
export async function DELETE() {
  const visitor = await visitorId();
  const sb = await resetSandbox(visitor);
  return Response.json({ sandbox: publicSandbox(sb), conversation: null });
}
