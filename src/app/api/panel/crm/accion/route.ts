import type {NextRequest} from "next/server";

import {NextResponse} from "next/server";

import {callCrm, crmErrorMessage} from "@/lib/crm";
import {rolDe} from "@/lib/panel";

export const dynamic = "force-dynamic";

// Solo estas acciones, con solo estos campos: la página no puede pedirle otra cosa a la planilla.
const ACCIONES = new Map([
  ["anotar", ["cliente", "campania", "llegada", "favoritas", "noGusto", "problema", "mejorar", "comentario", "fecha", "resultado", "fila"]],
  ["deshacer", ["cliente", "campania", "fila"]],
  ["telefono", ["cliente", "whatsapp"]],
]);

export async function POST(request: NextRequest) {
  const rol = rolDe(request);

  if (!rol) return NextResponse.json({error: "No autorizado."}, {status: 401});
  if (rol !== "admin") return NextResponse.json({error: "Sin permiso."}, {status: 403});

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const accion = String(body.accion || "anotar");
  const campos = ACCIONES.get(accion);

  if (!campos) return NextResponse.json({error: "Faltan datos."}, {status: 400});

  const data = Object.fromEntries(
    campos.map((campo) => [campo, typeof body[campo] === "string" ? body[campo] : ""]),
  );

  try {
    const result = await callCrm(accion, data);

    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({error: crmErrorMessage(error)}, {status: 400});
  }
}
