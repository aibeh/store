import type {NextRequest} from "next/server";

import {NextResponse} from "next/server";

import {
  PANEL_COOKIE,
  PANEL_SESSION_SECONDS,
  clearFailures,
  cookieValue,
  getIp,
  isLocked,
  isPanelConfigured,
  registerFailure,
  rolPorPin,
} from "@/lib/panel";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!isPanelConfigured()) {
    return NextResponse.json({error: "El panel todavía no está configurado."}, {status: 503});
  }

  const ip = getIp(request.headers);

  if (isLocked(ip)) {
    return NextResponse.json(
      {error: "Demasiados intentos. Probá de nuevo en unos minutos."},
      {status: 429},
    );
  }

  const body = (await request.json().catch(() => ({}))) as {pin?: unknown; panel?: unknown};
  const pin = typeof body.pin === "string" ? body.pin.trim() : "";
  const panel = body.panel === "admin" ? "admin" : "equipo";
  const rol = pin ? rolPorPin(pin, panel) : null;

  if (!rol) {
    registerFailure(ip);
    await new Promise((resolve) => setTimeout(resolve, 800));

    return NextResponse.json({error: "PIN incorrecto."}, {status: 401});
  }

  clearFailures(ip);

  const response = NextResponse.json({ok: true, rol});

  response.cookies.set(PANEL_COOKIE, cookieValue(rol), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: PANEL_SESSION_SECONDS,
  });

  return response;
}
