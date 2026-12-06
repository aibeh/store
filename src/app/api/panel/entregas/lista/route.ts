import type {NextRequest} from "next/server";

import {NextResponse} from "next/server";

import {callEntregas} from "@/lib/entregas";
import {rolDe} from "@/lib/panel";

export const dynamic = "force-dynamic";

// Hojas de entregas armadas ("Miércoles", "Viernes"...), para el selector de la pestaña.
export async function GET(request: NextRequest) {
  if (!rolDe(request)) return NextResponse.json({error: "No autorizado."}, {status: 401});

  try {
    const data = await callEntregas({accion: "lista"});

    return NextResponse.json(data, {headers: {"Cache-Control": "no-store"}});
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo leer la planilla.";

    return NextResponse.json({error: message}, {status: 502});
  }
}
