import type {NextRequest} from "next/server";

import {NextResponse} from "next/server";

import {callEntregas, postEntregas} from "@/lib/entregas";
import {rolDe} from "@/lib/panel";

export const dynamic = "force-dynamic";

export const maxDuration = 60;

const METODOS = ["efectivo", "transferencia", "cuenta_dni"];
const SIN_CACHE = {headers: {"Cache-Control": "no-store"}};

// La caja es solo de administración.
function sinPermiso(request: NextRequest) {
  const rol = rolDe(request);

  if (!rol) return NextResponse.json({error: "No autorizado."}, {status: 401});
  if (rol !== "admin") return NextResponse.json({error: "Sin permiso."}, {status: 403});

  return null;
}

function falla(error: unknown, porDefecto: string) {
  const message = error instanceof Error ? error.message : porDefecto;

  return NextResponse.json({error: message}, {status: 502});
}

// Cobros y gastos de una semana (o del mes completo con semana=0).
export async function GET(request: NextRequest) {
  const rechazo = sinPermiso(request);

  if (rechazo) return rechazo;

  const mes = (request.nextUrl.searchParams.get("mes") || "").trim().slice(0, 20);
  const semana = (request.nextUrl.searchParams.get("semana") || "").trim().slice(0, 2);

  try {
    return NextResponse.json(await callEntregas({accion: "caja", mes, semana}), SIN_CACHE);
  } catch (error) {
    return falla(error, "No se pudo leer la planilla.");
  }
}

// Marca (o deshace) un pago desde la caja.
export async function POST(request: NextRequest) {
  const rechazo = sinPermiso(request);

  if (rechazo) return rechazo;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const accion = String(body?.accion || "");
  const mes = String(body?.mes || "")
    .trim()
    .slice(0, 20);
  const semana = Number(body?.semana) || 0;
  const metodo = String(body?.metodo || "");
  const fila = Number(body?.fila);
  const monto = Number(body?.monto);
  const cliente = String(body?.cliente || "").slice(0, 200);

  const accionValida = accion === "deshacer" || (accion === "pagar" && METODOS.includes(metodo));

  if (!accionValida || !mes || !cliente || !Number.isInteger(fila) || fila <= 0 || !(monto > 0)) {
    return NextResponse.json({error: "Faltan datos."}, {status: 400});
  }

  try {
    const data = await postEntregas({
      caja: true,
      accion,
      metodo,
      mes,
      semana,
      filas: [{fila, monto, cliente}],
    });

    return NextResponse.json(data, SIN_CACHE);
  } catch (error) {
    return falla(error, "No se pudo guardar en la planilla.");
  }
}
