import "server-only";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}. See .env.example.`);
  return value;
}

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  const n = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export const config = {
  get mongoUri() {
    return required("MONGODB_URI");
  },
  get geminiApiKey() {
    return required("GEMINI_API_KEY");
  },
  dbName: process.env.MONGODB_DB ?? "aisle",
  chatModel: process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite",

  /** A visitor's demo store and chats are deleted this long after they start. */
  retentionHours: int("RETENTION_HOURS", 24),
  /** Longest wait for a rate-limit retry. The free tier asks for up to ~60s; a visitor shouldn't wait that long. */
  get retryMaxWaitMs() {
    return int("RETRY_MAX_WAIT_MS", 30_000);
  },
  /** Model calls allowed for one customer message before the agent must answer. */
  maxSteps: int("MAX_AGENT_STEPS", 6),

  /** Daily caps keep the public demo inside the Gemini free tier. */
  limits: {
    messagesPerVisitor: int("LIMIT_MESSAGES_PER_VISITOR", 30),
    messagesGlobal: int("LIMIT_MESSAGES_GLOBAL", 300),
  },
};
