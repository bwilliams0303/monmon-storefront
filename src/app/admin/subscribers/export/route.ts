import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
import { signupsToCsv } from "@/lib/newsletter/csv";
import { listSignups } from "@/lib/newsletter/service";

// GET handlers are not cached by default; this reads the database on every request.

/** GET /admin/subscribers/export: every sign-up as a CSV file, newest first. */
export async function GET() {
  await requireAdmin();

  const csv = signupsToCsv(await listSignups(getDb()));
  const day = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="subscribers-${day}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
