import "server-only";
import { ApiError, GoogleGenAI } from "@google/genai";
import { config } from "./config";

let ai: GoogleGenAI | undefined;
export function gemini(): GoogleGenAI {
  ai ??= new GoogleGenAI({ apiKey: config.geminiApiKey });
  return ai;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The wait Gemini asks for in a 429 ("retryDelay": "25s"), in milliseconds. */
function retryDelayMs(err: ApiError): number | null {
  const m = err.message.match(/"retryDelay":\s*"(\d+(?:\.\d+)?)s"/) ?? err.message.match(/retry in (\d+(?:\.\d+)?)s/i);
  return m ? Math.ceil(Number(m[1]) * 1000) + 500 : null;
}

/**
 * Retries rate-limit and transient server errors. Waits as long as Gemini asks
 * (up to maxWaitMs per attempt) and otherwise backs off exponentially.
 */
export async function withRetry<T>(fn: () => Promise<T>, { attempts = 4, maxWaitMs = config.retryMaxWaitMs } = {}): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (!(err instanceof ApiError) || i >= attempts - 1) throw err;
      if (err.status !== 429 && err.status < 500) throw err;
      const asked = err.status === 429 ? retryDelayMs(err) : null;
      const wait = asked ?? 1000 * 2 ** i;
      if (wait > maxWaitMs) throw err;
      await sleep(wait);
    }
  }
}

/** Turns SDK errors into a message that is safe to show visitors. */
export function friendlyError(err: unknown): { status: number; message: string } {
  if (err instanceof ApiError) {
    if (err.status === 429)
      return { status: 429, message: "The demo hit the AI provider's free-tier rate limit. Try again in a minute." };
    if (err.status >= 500)
      return { status: 502, message: "The AI provider is having trouble right now. Try again shortly." };
  }
  console.error(err);
  return { status: 500, message: "Something went wrong. Please try again." };
}
