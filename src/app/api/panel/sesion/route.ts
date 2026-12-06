import type {NextRequest} from "next/server";

import {NextResponse} from "next/server";

import {rolDe} from "@/lib/panel";

export const dynamic = "force-dynamic";

// Le dice a la página si hay una sesión abierta y de qué nivel.
export async function GET(request: NextRequest) {
  const rol = rolDe(request);

  if (!rol) return NextResponse.json({error: "No autorizado."}, {status: 401});

  return NextResponse.json({ok: true, rol}, {headers: {"Cache-Control": "no-store"}});
}
