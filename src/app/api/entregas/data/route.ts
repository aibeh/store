import type {NextRequest} from "next/server";

import {NextResponse} from "next/server";

import {ENTREGAS_COOKIE, callEntregas, isAuthorized} from "@/lib/entregas";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!isAuthorized(request.cookies.get(ENTREGAS_COOKIE)?.value)) {
    return NextResponse.json({error: "No autorizado."}, {status: 401});
  }

  const dia = (request.nextUrl.searchParams.get("dia") || "").trim().slice(0, 60);

  if (!dia) {
    return NextResponse.json({error: "Elegí un día."}, {status: 400});
  }

  try {
    const data = await callEntregas({accion: "entregas", dia});

    return NextResponse.json(data, {headers: {"Cache-Control": "no-store"}});
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo leer la planilla.";

    return NextResponse.json({error: message}, {status: 502});
  }
}
