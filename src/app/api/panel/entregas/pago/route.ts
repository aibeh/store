import type {NextRequest} from "next/server";

import {NextResponse} from "next/server";

import {postEntregas} from "@/lib/entregas";
import {rolDe} from "@/lib/panel";

export const dynamic = "force-dynamic";

export const maxDuration = 60;

const METODOS = ["efectivo", "transferencia", "cuenta_dni"];

// Anota en el Libro Diario si un cliente pagó o no pagó (o lo desmarca). Solo administración.
export async function POST(request: NextRequest) {
  const rol = rolDe(request);

  if (!rol) return NextResponse.json({error: "No autorizado."}, {status: 401});
  if (rol !== "admin") return NextResponse.json({error: "Sin permiso."}, {status: 403});

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const accion = String(body?.accion || "");
  const dia = String(body?.dia || "")
    .trim()
    .slice(0, 60);
  const id = String(body?.id || "").slice(0, 200);
  const metodo = String(body?.metodo || "");
  const filas = (Array.isArray(body?.filas) ? body.filas.slice(0, 10) : []).map((f) => ({
    fila: Number((f as {fila?: unknown} | null)?.fila),
    monto: Number((f as {monto?: unknown} | null)?.monto),
  }));

  const accionValida =
    accion === "deshacer" ||
    accion === "no_pago" ||
    (accion === "pagar" && METODOS.includes(metodo));
  const valido =
    accionValida &&
    dia &&
    id &&
    filas.length > 0 &&
    filas.every((f) => Number.isInteger(f.fila) && f.fila > 0 && Number.isFinite(f.monto));

  if (!valido) return NextResponse.json({error: "Faltan datos."}, {status: 400});

  try {
    const data = await postEntregas({accion, dia, id, metodo, filas});

    return NextResponse.json(data, {headers: {"Cache-Control": "no-store"}});
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo guardar en la planilla.";

    return NextResponse.json({error: message}, {status: 502});
  }
}
