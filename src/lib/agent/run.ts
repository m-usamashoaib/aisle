import "server-only";
import {
  FunctionCallingConfigMode,
  type Content,
  type FunctionCall,
  type GenerateContentResponseUsageMetadata,
  type Part,
} from "@google/genai";
import { config } from "../config";
import type { Conversation } from "../db";
import { gemini, withRetry } from "../gemini";
import type { SandboxStore } from "../store/cas";
import type { ChatEvent, StreamMessage } from "./events";
import { systemPrompt } from "./prompt";
import { FUNCTION_DECLARATIONS, isWriteTool, runTool, type ToolOutcome } from "./tools";

const uid = () => crypto.randomUUID().slice(0, 8);

/** Contents kept in the model's context; older turns are dropped at a clean boundary. */
const MAX_HISTORY = 60;

function isCustomerTurn(c: Content) {
  return c.role === "user" && (c.parts ?? []).some((p) => typeof p.text === "string");
}

/** Drops old turns, always starting the history at a customer message so call/response pairs stay intact. */
export function trimHistory(history: Content[]): Content[] {
  if (history.length <= MAX_HISTORY) return history;
  let start = history.length - MAX_HISTORY;
  while (start < history.length && !isCustomerTurn(history[start])) start++;
  return history.slice(start);
}

/**
 * Streaming splits text into many small parts. Join neighbouring plain-text parts,
 * but keep any part carrying a thought signature exactly as it arrived: Gemini needs
 * those sent back unchanged on the next request.
 */
function compactParts(parts: Part[]): Part[] {
  const out: Part[] = [];
  for (const part of parts) {
    const prev = out[out.length - 1];
    const plain = (p?: Part) =>
      p && typeof p.text === "string" && !p.thought && !p.thoughtSignature && Object.keys(p).length === 1;
    if (plain(part) && plain(prev)) prev!.text += part.text!;
    else out.push({ ...part });
  }
  return out;
}

/**
 * Runs one tool. Reads see the store as it is now; tools that add a request or a ticket
 * run inside an atomic update, so they never overwrite a change made during the reply.
 */
async function callTool(store: SandboxStore, conversationId: string, now: number, call: FunctionCall): Promise<ToolOutcome> {
  const name = call.name!;
  if (!isWriteTool(name)) return runTool(name, call.args, { sb: await store.read(), now, conversationId });
  return store.update((sb) => {
    const outcome = runTool(name, call.args, { sb, now, conversationId });
    const log = (text: string) => sb.activity.push({ at: new Date(now).toISOString(), text });
    if (outcome.proposal) log(`Agent proposed: ${outcome.proposal.title}.`);
    if (outcome.ticket) log(`Handed off to a human: ticket ${outcome.ticket.id}.`);
    return { save: Boolean(outcome.proposal ?? outcome.ticket), value: outcome };
  });
}

type RunInput = {
  store: SandboxStore;
  conversationId: string;
  /** The model's view of the conversation so far. Extended in place. */
  history: Content[];
  /** Token counts for the conversation. Updated in place. */
  usage: Conversation["usage"];
  /** Notes about confirmed or declined actions since the last message, then the customer's message. */
  userParts: Part[];
  now?: number;
};

/**
 * One customer message through the agent loop: call the model, run the tools it asks
 * for, feed the results back, and repeat until it answers in text (or the step limit).
 * Requests and tickets are saved to the store before they're yielded.
 */
export async function* runAgent({
  store,
  conversationId,
  history,
  usage: totals,
  userParts,
  now = Date.now(),
}: RunInput): AsyncGenerator<StreamMessage> {
  history.push({ role: "user", parts: userParts });
  const customerName = (await store.read()).customer.name;

  for (let step = 0; step < config.maxSteps; step++) {
    const lastStep = step === config.maxSteps - 1;
    const stream = await withRetry(() =>
      gemini().models.generateContentStream({
        model: config.chatModel,
        contents: trimHistory(history),
        config: {
          systemInstruction: systemPrompt(customerName, now),
          tools: [{ functionDeclarations: FUNCTION_DECLARATIONS }],
          // On the last step the model has to answer with what it has.
          toolConfig: lastStep ? { functionCallingConfig: { mode: FunctionCallingConfigMode.NONE } } : undefined,
          maxOutputTokens: 1024,
        },
      }),
    );

    const parts: Part[] = [];
    const textId = uid();
    let text = "";
    let usage: GenerateContentResponseUsageMetadata | undefined;
    for await (const chunk of stream) {
      for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
        parts.push(part);
        if (part.text && !part.thought) {
          text += part.text;
          yield { type: "delta", id: textId, text: part.text };
        }
      }
      // Each streamed chunk carries the running totals; the last one is the full count.
      if (chunk.usageMetadata) usage = chunk.usageMetadata;
    }
    totals.modelCalls += 1;
    totals.inputTokens += usage?.promptTokenCount ?? 0;
    totals.outputTokens += (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0);

    history.push({ role: "model", parts: compactParts(parts) });
    if (text.trim()) {
      yield { type: "event", event: { type: "assistant", id: textId, text: text.trim() } };
    }

    const calls = parts.map((p) => p.functionCall).filter((c): c is FunctionCall => !!c?.name);
    if (calls.length === 0) {
      if (!text.trim()) {
        const event: ChatEvent = {
          type: "assistant",
          id: uid(),
          text: "Sorry, I couldn't put an answer together. Could you try asking that another way?",
        };
        yield { type: "event", event };
      }
      return;
    }

    const responses: Part[] = [];
    for (const call of calls) {
      const outcome = await callTool(store, conversationId, now, call);
      const toolEvent: ChatEvent = {
        type: "tool",
        id: uid(),
        name: call.name!,
        args: call.args ?? {},
        ok: outcome.ok,
        summary: outcome.summary,
      };
      yield { type: "event", event: toolEvent };

      if (outcome.proposal) {
        const event: ChatEvent = { type: "proposal", id: uid(), proposalId: outcome.proposal.id };
        yield { type: "event", event, proposal: outcome.proposal };
      }
      if (outcome.ticket) {
        const event: ChatEvent = { type: "handoff", id: uid(), ticket: outcome.ticket };
        yield { type: "event", event };
      }
      responses.push({ functionResponse: { id: call.id, name: call.name, response: outcome.result } });
    }
    history.push({ role: "user", parts: responses });
  }
}
