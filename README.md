# Aisle · An AI shop assistant that takes real actions, with your OK

A customer support agent for an online store. It looks up orders, checks stock and policies, and starts **returns, exchanges and cancellations**, but it can only *propose* those changes: the customer confirms each one with a button, and the store's rules are enforced in code, not in the prompt.

Built with **Next.js 16, TypeScript, MongoDB and Google Gemini function calling**.

**🔗 Live demo:** [aisle-gamma-ruby.vercel.app](https://aisle-gamma-ruby.vercel.app) · **👤 Author:** [Muhammad Usama Shoaib](https://m-usamashoaib.github.io)

![Next.js](https://img.shields.io/badge/Next.js-16-black) ![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6) ![MongoDB](https://img.shields.io/badge/MongoDB-Atlas-47a248) ![Gemini](https://img.shields.io/badge/Google-Gemini%20function%20calling-4285f4) ![License](https://img.shields.io/badge/license-MIT-blue)

## Try it

Every visitor gets their own copy of a made-up store, **Juniper & Co.**, signed in as the demo customer Sam Rivera with five orders. Things to ask:

| Ask | What happens |
|---|---|
| "Where's my order #1042?" | Looks up the order; answers with the carrier, tracking number and delivery date |
| "Can I swap the hoodie from 1042 for a medium?" | Checks stock, then shows an **exchange card**; confirming reserves the new size and updates the order |
| "I need my rain jacket in a medium" | That colour is sold out in M, so it offers the colours that are in stock and lets you choose |
| "Return the chinos from order 1021" | Refuses: delivered 45 days ago, outside the 30-day window |
| "Return the graphic tee from 1033" | Refuses: it's a final-sale item |
| "Show me order #1007" | That order belongs to another customer, so it's reported as not on your account |
| "My beanie arrived with a hole in it" | Opens a ticket for a human teammate |

The **Store owner view** (`/admin`) shows what a support team would watch: tickets, every proposed action and the customer's decision, full transcripts with each tool call, and token usage.

## Features

- **Tool-using agent:** nine tools (product search, product details, orders, policies, return, exchange, cancel, hand off to a human) with Gemini function calling, looping until it can answer
- **Human in the loop:** write tools never change anything. They create a pending request; only the customer's Confirm button runs it, and the store rules are checked again at that moment
- **Rules in code, not in the prompt:** return windows, final-sale items, stock and "only your own orders" are plain functions shared by the tools and the confirm endpoint, with unit tests
- **Order privacy at the tool level:** the tools only ever load the signed-in customer's orders, and another customer's order gives the model the same answer as one that doesn't exist. Tests check this for every order tool
- **Each request is answered exactly once:** confirmations are versioned compare-and-swap writes, so double clicks, two tabs, or a Confirm pressed while the agent is still replying can't run an action twice or get lost
- **Visible reasoning steps:** each answer shows the tools the agent called and what they returned (toggleable)
- **Streaming:** tool calls, confirmation cards and the answer stream to the browser over NDJSON
- **Evals:** `npm run eval` runs ten scripted customer messages against the real model and checks what the agent *did* (which tools, which proposals, what it refused) as well as what it said. Last run on 1 December 2026: 10/10 in three runs out of three. Model answers vary, so treat it as a regression check rather than a guarantee
- **Free-tier friendly:** daily caps per visitor and for the whole demo, retries that honour Gemini's `retryDelay`, and a step limit per message; each visitor's store and chats are deleted after 24 hours

## How it works

```
customer message
      │
      ▼
 ┌───────────────── agent loop (max 6 model calls) ─────────────────┐
 │  Gemini ──► function calls ──► tools ──► results ──► Gemini ...  │
 │                                  │                               │
 │        read tools: catalog, orders, policies (scoped to you)     │
 │        write tools: create a PENDING request, change nothing     │
 └──────────────────────────────────┬───────────────────────────────┘
                                    ▼
          streamed to the browser: steps · request cards · answer
                                    │
                     customer presses Confirm or Decline
                                    ▼
      POST /api/actions/:id ──► rules re-checked ──► order + stock updated
                                    │
          "[Store update]" note added to the next model turn
```

Design choices worth calling out:

- **The model proposes, code disposes.** Prompts are guidance; anything with consequences (refunds, stock, cancellations) runs in a separate endpoint the model can't call.
- **Exact history, including thought signatures.** The model's turns are stored as they arrived, so Gemini gets its own function calls and thought signatures back unchanged on the next request. Old turns are trimmed only at a customer message, so a function call is never separated from its result.
- **Compare-and-swap instead of last write wins.** Each change is applied to a fresh copy of the visitor's store, rules included, and saved only if the version hasn't moved; otherwise it's applied again to the newer copy. The pending check, the rules and the action are saved together or not at all.
- **Saved before it's shown.** Requests and chat events are stored as they happen, so a card on screen can be confirmed before the reply has finished. A conversation answers one message at a time, and a decision made mid-reply is kept for the agent's next turn.
- **A failed turn never reaches the model's history**, so a half-finished tool call can't break the next message.
- **Tool arguments are validated with Zod** before anything runs, and the same schemas generate the JSON Schema Gemini sees.

## Tech stack

Next.js 16 (App Router, Route Handlers) · React 19 · TypeScript · Google Gemini (`@google/genai`, function calling) · MongoDB · Zod · Tailwind CSS v4 · Node test runner

## Project structure

```
src/
  app/api/chat/             agent turn, streamed as NDJSON
  app/api/actions/[id]/     confirm or decline a proposed action
  app/api/state/            load or reset the visitor's demo store
  app/admin/                store owner view
  components/shop.tsx       chat, request cards, orders panel
  lib/agent/run.ts          the agent loop
  lib/agent/tools.ts        tool definitions, Zod schemas, proposals
  lib/agent/prompt.ts       system prompt
  lib/store/rules.ts        store rules and actions (unit tested)
  lib/store/decide.ts       confirming or declining a request (unit tested)
  lib/store/cas.ts          compare-and-swap updates
  lib/conversations.ts      transcript, notes and the one-reply-at-a-time lock
  lib/store/catalog.ts      demo catalog
  lib/store/seed.ts         demo orders, one scenario each
scripts/
  setup-db.ts               TTL and lookup indexes
  eval.ts                   behaviour checks against the real model
```

## Getting started

You need Node.js 20+, a free [MongoDB Atlas](https://www.mongodb.com/atlas) cluster and a free [Gemini API key](https://aistudio.google.com/apikey).

```bash
git clone https://github.com/m-usamashoaib/aisle.git
cd aisle
npm install
cp .env.example .env.local     # then fill in GEMINI_API_KEY and MONGODB_URI
npm run db:setup               # creates the indexes
npm run dev                    # http://localhost:3000
```

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server |
| `npm test` | Unit tests: store rules, concurrent confirmations, tool privacy |
| `npm run test:db` | The same races against a real MongoDB, in a separate `aisle_test` database |
| `npm run eval` | Run the agent against scripted customer messages (uses the API) |
| `npm run typecheck` | Generate route types and run `tsc` |
| `npm run db:setup` | Create TTL and lookup indexes |

## Deploying to Vercel

1. Import the repository in Vercel.
2. Add `GEMINI_API_KEY`, `MONGODB_URI` and `MONGODB_DB` as environment variables.
3. In Atlas, allow connections from Vercel (Network Access).
4. Deploy, then run `npm run db:setup` once from your machine against the same database.

## Connecting a real store

The store lives behind a small set of functions in `src/lib/store/`. To run this on a real shop, replace the sandbox with calls to Shopify's Admin API (orders, inventory, returns) and keep everything else: the tools, the confirmation flow and the rules.

## License

MIT
