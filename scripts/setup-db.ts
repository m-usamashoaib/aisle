// Creates the indexes Aisle needs. Run once per database: npm run db:setup
import { collections, db } from "../src/lib/db";

async function main() {
  const c = await collections();
  // TTL indexes: MongoDB deletes each record once its expiresAt passes.
  for (const col of [c.sandboxes, c.conversations, c.usage]) {
    await col.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  }
  await c.conversations.createIndex({ visitor: 1, updatedAt: -1 });
  console.log("Indexes ready.");
  await (await db()).client.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
