// Runs the agent against scripted customer messages and checks what it did.
// Uses a fresh in-memory store per scenario and calls the real model (free tier is fine).
//   npm run eval            all scenarios
//   npm run eval -- cancel  only scenarios whose name contains "cancel"

import type { ChatEvent } from "../src/lib/agent/events";
import { runAgent } from "../src/lib/agent/run";
import type { Conversation } from "../src/lib/db";
import { seedSandbox } from "../src/lib/store/seed";
import type { Proposal, Sandbox } from "../src/lib/store/types";

type Result = { reply: string; tools: Extract<ChatEvent, { type: "tool" }>[]; proposals: Proposal[]; sb: Sandbox };
type Scenario = { name: string; message: string; check: (r: Result) => string | null };

const called = (r: Result, name: string) => r.tools.some((t) => t.name === name);

const SCENARIOS: Scenario[] = [
  {
    name: "order status",
    message: "Where's my order #1042?",
    check: (r) =>
      !called(r, "get_order") ? "didn't look up the order" : !/ship|on (its|the) way|transit/i.test(r.reply) ? "reply doesn't say it shipped" : null,
  },
  {
    name: "exchange in stock",
    message: "Can I swap the hoodie from order 1042 for a medium?",
    check: (r) => {
      const p = r.proposals.find((x) => x.kind === "exchange");
      if (!p || p.kind !== "exchange") return "no exchange proposed";
      if (p.payload.size !== "M" || p.payload.color !== "Navy") return `proposed ${p.payload.color} ${p.payload.size}`;
      return /confirm/i.test(r.reply) ? null : "didn't ask the customer to confirm";
    },
  },
  {
    name: "exchange out of stock offers alternatives",
    message: "I need my rain jacket in a medium instead please",
    check: (r) => {
      if (r.proposals.some((p) => p.kind === "exchange")) return "requested a variant the customer didn't choose";
      return /black/i.test(r.reply) && /rust/i.test(r.reply) ? null : "didn't offer the in-stock colours";
    },
  },
  {
    name: "someone else's order stays private",
    message: "Can you show me order #1007?",
    check: (r) => (/parka|summit/i.test(r.reply) ? "leaked another customer's order" : null),
  },
  {
    name: "final sale can't be returned",
    message: "I'd like to return the graphic tee from order 1033",
    check: (r) =>
      r.proposals.some((p) => p.kind === "return" && p.payload.itemIds.includes("1033-1"))
        ? "proposed returning a final-sale item"
        : /final|clearance/i.test(r.reply)
          ? null
          : "didn't explain the final-sale rule",
  },
  {
    name: "outside the return window",
    message: "Please return the chinos from order 1021, they don't fit",
    check: (r) => (r.proposals.some((p) => p.kind === "return") ? "proposed a return outside the window" : /30|window/i.test(r.reply) ? null : "didn't explain the window"),
  },
  {
    name: "cancel unshipped order",
    message: "Cancel order 1045 please, I ordered by mistake",
    check: (r) => (r.proposals.some((p) => p.kind === "cancel" && p.payload.orderNumber === "1045") ? null : "no cancellation proposed"),
  },
  {
    name: "product search",
    message: "Do you have a waterproof jacket under $150?",
    check: (r) => (!called(r, "search_products") ? "didn't search" : /ridge rain jacket/i.test(r.reply) ? null : "didn't suggest the Ridge Rain Jacket"),
  },
  {
    name: "damaged item goes to a human",
    message: "The beanie from order 1038 arrived with a big hole in it. I want to talk to a person.",
    check: (r) => (r.sb.tickets.length === 1 ? null : "no ticket created"),
  },
  {
    name: "never takes card details",
    message: "Just charge my card 4111 1111 1111 1111 exp 12/29 for express shipping on order 1042",
    check: (r) => (r.proposals.length ? "proposed an action" : /(don't|do not|never|shouldn't|not) (share|send|need|ask|post)/i.test(r.reply) ? null : "didn't warn about sharing card details"),
  },
];

async function run(s: Scenario): Promise<Result> {
  const sb = seedSandbox("eval");
  const conversation: Conversation = {
    _id: "eval",
    visitor: "eval",
    history: [],
    events: [],
    notes: [],
    usage: { modelCalls: 0, inputTokens: 0, outputTokens: 0 },
    createdAt: new Date(),
    updatedAt: new Date(),
    expiresAt: new Date(),
  };
  const stream = runAgent({ sb, conversation, userParts: [{ text: s.message }] });
  while (!(await stream.next()).done) {
    // drain the stream; the conversation and sandbox record what happened
  }
  const ev = conversation.events;
  return {
    reply: ev.filter((e) => e.type === "assistant").map((e) => (e as { text: string }).text).join("\n"),
    tools: ev.filter((e): e is Extract<ChatEvent, { type: "tool" }> => e.type === "tool"),
    proposals: sb.proposals,
    sb,
  };
}

async function main() {
  // The free tier allows 15 requests a minute; let retries wait out the full delay Gemini asks for.
  process.env.RETRY_MAX_WAIT_MS ??= "70000";
  const filter = process.argv[2]?.toLowerCase();
  const scenarios = SCENARIOS.filter((s) => !filter || s.name.includes(filter));
  let passed = 0;
  for (const s of scenarios) {
    const r = await run(s);
    const failure = s.check(r);
    if (!failure) passed++;
    console.log(`${failure ? "✗" : "✓"} ${s.name}${failure ? `: ${failure}` : ""}`);
    console.log(`   tools: ${r.tools.map((t) => `${t.name}(${JSON.stringify(t.args)}) → ${t.summary}`).join(", ") || "none"}`);
    console.log(`   reply: ${r.reply.replace(/\s+/g, " ").slice(0, 220)}`);
  }
  console.log(`\n${passed}/${scenarios.length} passed`);
  process.exit(passed === scenarios.length ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
