import type {NextRequest} from "next/server";

import {NextResponse} from "next/server";

import {callCrm, crmErrorMessage} from "@/lib/crm";
import {rolDe} from "@/lib/panel";

export const dynamic = "force-dynamic";

// Clientes con su segmento, ritmo y contactos. Solo para el nivel admin.
export async function GET(request: NextRequest) {
  const rol = rolDe(request);

  if (!rol) return NextResponse.json({error: "No autorizado."}, {status: 401});
  if (rol !== "admin") return NextResponse.json({error: "Sin permiso."}, {status: 403});

  try {
    const data = await callCrm("lista");

    return NextResponse.json(data, {headers: {"Cache-Control": "no-store"}});
  } catch (error) {
    return NextResponse.json({error: crmErrorMessage(error)}, {status: 502});
  }
}
