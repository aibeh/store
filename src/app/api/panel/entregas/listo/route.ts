import type {NextRequest} from "next/server";

import {NextResponse} from "next/server";

import {postEntregas} from "@/lib/entregas";
import {rolDe} from "@/lib/panel";

export const dynamic = "force-dynamic";

export const maxDuration = 60;

// Marca (o desmarca) un pedido como empaquetado. Lo pueden usar el equipo y administración.
export async function POST(request: NextRequest) {
  if (!rolDe(request)) return NextResponse.json({error: "No autorizado."}, {status: 401});

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const dia = String(body?.dia || "")
    .trim()
    .slice(0, 60);
  const id = String(body?.id || "").slice(0, 200);
  const listo = body?.listo;

  if (!dia || !id || typeof listo !== "boolean") {
    return NextResponse.json({error: "Faltan datos."}, {status: 400});
  }

  try {
    await postEntregas({accion: "listo", dia, id, listo});

    return NextResponse.json({ok: true}, {headers: {"Cache-Control": "no-store"}});
  } catch (error) {
    let message = error instanceof Error ? error.message : "No se pudo guardar en la planilla.";

    if (message === "accion no soportada") message = "Falta actualizar el script en la planilla.";

    return NextResponse.json({error: message}, {status: 502});
  }
}
