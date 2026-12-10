import type {NextRequest} from "next/server";

import {NextResponse} from "next/server";

import {callEntregas, postEntregas} from "@/lib/entregas";
import {rolDe} from "@/lib/panel";

export const dynamic = "force-dynamic";

export const maxDuration = 60;

const SIN_CACHE = {headers: {"Cache-Control": "no-store"}};

// Gastos del Libro Diario. Solo administración.
function sinPermiso(request: NextRequest) {
  const rol = rolDe(request);

  if (!rol) return NextResponse.json({error: "No autorizado."}, {status: 401});
  if (rol !== "admin") return NextResponse.json({error: "Sin permiso."}, {status: 403});

  return null;
}

function fallo(error: unknown) {
  const message = error instanceof Error ? error.message : "Sin conexión con la planilla.";

  return NextResponse.json({error: message}, {status: 502});
}

export async function GET(request: NextRequest) {
  const no = sinPermiso(request);

  if (no) return no;

  const params = request.nextUrl.searchParams;

  try {
    const data = await callEntregas({
      accion: "gastos",
      mes: (params.get("mes") || "").slice(0, 20),
      semana: (params.get("semana") || "").slice(0, 2),
    });

    return NextResponse.json(data, SIN_CACHE);
  } catch (error) {
    return fallo(error);
  }
}

export async function POST(request: NextRequest) {
  const no = sinPermiso(request);

  if (no) return no;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const accion = String(body?.accion || "");

  if (accion !== "agregar" && accion !== "borrar") {
    return NextResponse.json({error: "Faltan datos."}, {status: 400});
  }

  try {
    const data = await postEntregas({
      accion: `gasto_${accion}`,
      mes: String(body?.mes || "").slice(0, 20),
      semana: Number(body?.semana),
      categoria: String(body?.categoria || "").slice(0, 60),
      descripcion: String(body?.descripcion || "").slice(0, 200),
      monto: Number(body?.monto),
      fila: Number(body?.fila),
    });

    return NextResponse.json(data, SIN_CACHE);
  } catch (error) {
    return fallo(error);
  }
}
