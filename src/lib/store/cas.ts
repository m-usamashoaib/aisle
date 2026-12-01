// Compare-and-swap updates for a sandbox. Two requests can change the same store at
// once (a Confirm pressed while the agent is still replying, a double click, a second
// tab), so every change is applied to a fresh copy and saved only if nobody else saved
// first. Otherwise it's applied again to the newer copy, rules and all.

import type { Sandbox } from "./types";

export type SandboxIO = {
  load: () => Promise<Sandbox>;
  /** Saves `next` only if the stored version is still `expected`. Returns whether it did. */
  swap: (next: Sandbox, expected: number | undefined) => Promise<boolean>;
};

/** What a change decided: whether to save it, and what to hand back to the caller. */
export type Change<T> = { save: boolean; value: T };

const MAX_ATTEMPTS = 25;

/** `change` can run more than once, so it must only touch the sandbox it's given. */
export async function casUpdate<T>(io: SandboxIO, change: (sb: Sandbox) => Change<T>): Promise<{ sb: Sandbox; value: T }> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const sb = await io.load();
    const expected = sb.version as number | undefined;
    const { save, value } = change(sb);
    if (!save) return { sb, value };
    // Always increases, even across a reset, so an old copy can never match a newer store.
    sb.version = Math.max(Date.now(), (expected ?? 0) + 1);
    if (await io.swap(sb, expected)) return { sb, value };
    await new Promise((r) => setTimeout(r, Math.random() * 20 * (attempt + 1)));
  }
  throw new Error("The store is too busy to save this change.");
}

/** How the agent reaches the store: reads are always fresh, changes are always atomic. */
export type SandboxStore = {
  read: () => Promise<Sandbox>;
  update: <T>(change: (sb: Sandbox) => Change<T>) => Promise<T>;
};

/** A store kept in memory, for the tests and the eval. */
export function memoryStore(initial: Sandbox): SandboxStore & { io: SandboxIO } {
  let current = structuredClone(initial);
  const io: SandboxIO = {
    load: async () => structuredClone(current),
    swap: async (next, expected) => {
      if (current.version !== expected) return false;
      current = structuredClone(next);
      return true;
    },
  };
  return { io, read: io.load, update: async (change) => (await casUpdate(io, change)).value };
}
