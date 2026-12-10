import { currentActor } from "@/lib/session";
import { getPool } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { errorReportCsv } from "@/services/imports";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const a = await currentActor();
  if (!a) return new Response("unauthorized", { status: 401 });
  const { id } = await params;
  try {
    const csv = await errorReportCsv(getPool(), a, Number(id));
    return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="import-${id}-errors.csv"` } });
  } catch (e) {
    if (e instanceof AppError) return new Response(e.message, { status: e.status });
    throw e;
  }
}
