import type {NextRequest} from "next/server";

import {NextResponse} from "next/server";

import {callCocina} from "@/lib/cocina";
import {rolDe} from "@/lib/panel";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!rolDe(request)) return NextResponse.json({error: "No autorizado."}, {status: 401});

  try {
    const data = await callCocina({accion: "cocina"});

    return NextResponse.json(data, {headers: {"Cache-Control": "no-store"}});
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo leer la planilla.";

    return NextResponse.json({error: message}, {status: 502});
  }
}
