import { currentActor } from "@/lib/session";
import { can } from "@/lib/permissions";
import { TEMPLATES, templateCsv, ImportKind } from "@/services/imports";

export async function GET(_req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const a = await currentActor();
  if (!a || !can(a, "import.manage")) return new Response("forbidden", { status: 403 });
  const { kind } = await params;
  if (!(kind in TEMPLATES)) return new Response("not found", { status: 404 });
  return new Response(templateCsv(kind as ImportKind), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="template-${kind}.csv"` } });
}
