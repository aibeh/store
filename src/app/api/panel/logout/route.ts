import {NextResponse} from "next/server";

import {PANEL_COOKIE} from "@/lib/panel";

export const dynamic = "force-dynamic";

export async function POST() {
  const response = NextResponse.json({ok: true});

  response.cookies.set(PANEL_COOKIE, "", {path: "/", maxAge: 0});

  return response;
}
