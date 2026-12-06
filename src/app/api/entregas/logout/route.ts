import {NextResponse} from "next/server";

import {ENTREGAS_COOKIE} from "@/lib/entregas";

export const dynamic = "force-dynamic";

export async function POST() {
  const response = NextResponse.json({ok: true});

  response.cookies.set(ENTREGAS_COOKIE, "", {path: "/", maxAge: 0});

  return response;
}
