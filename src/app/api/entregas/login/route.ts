import type {NextRequest} from "next/server";

import {NextResponse} from "next/server";

import {
  ENTREGAS_COOKIE,
  ENTREGAS_SESSION_SECONDS,
  clearFailures,
  getIp,
  isEntregasConfigured,
  isLocked,
  pinMatches,
  registerFailure,
  sessionValue,
} from "@/lib/entregas";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!isEntregasConfigured()) {
    return NextResponse.json({error: "La página todavía no está configurada."}, {status: 503});
  }

  const ip = getIp(request.headers);

  if (isLocked(ip)) {
    return NextResponse.json(
      {error: "Demasiados intentos. Probá de nuevo en unos minutos."},
      {status: 429},
    );
  }

  const body = (await request.json().catch(() => ({}))) as {pin?: unknown};
  const pin = typeof body.pin === "string" ? body.pin.trim() : "";

  if (!pin || !pinMatches(pin)) {
    registerFailure(ip);
    await new Promise((resolve) => setTimeout(resolve, 800));

    return NextResponse.json({error: "PIN incorrecto."}, {status: 401});
  }

  clearFailures(ip);

  const response = NextResponse.json({ok: true});

  response.cookies.set(ENTREGAS_COOKIE, sessionValue(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: ENTREGAS_SESSION_SECONDS,
  });

  return response;
}
