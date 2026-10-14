import { defineConfig } from "drizzle-kit";

// Only `drizzle-kit generate` is used (no DB connection needed).
// Migrations are applied by scripts/migrate.ts, which goes through the same
// Neon WebSocket driver setup as the app.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
});
