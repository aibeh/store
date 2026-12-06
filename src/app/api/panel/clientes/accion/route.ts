import type {NextRequest} from "next/server";

import {NextResponse} from "next/server";

import {callClientes, errorMessage} from "@/lib/clientes";
import {rolDe} from "@/lib/panel";

export const dynamic = "force-dynamic";

// Solo estas acciones, con solo estos campos: la página no puede pedirle otra cosa a la planilla.
const PERMITIDAS: Record<string, string[]> = {
  alta: ["fila", "usuario", "password"],
  sumar: ["fila", "cantidad", "motivo"],
  password: ["fila", "password"],
  saludado: ["fila", "anio"],
};

export async function POST(request: NextRequest) {
  const rol = rolDe(request);

  if (!rol) return NextResponse.json({error: "No autorizado."}, {status: 401});
  if (rol !== "admin") return NextResponse.json({error: "Sin permiso."}, {status: 403});

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const tipo = String(body.tipo || "");
  const campos = PERMITIDAS[tipo];

  if (!campos) return NextResponse.json({error: "Acción desconocida."}, {status: 400});

  const data = Object.fromEntries(campos.map((campo) => [campo, body[campo]]));

  try {
    const result = await callClientes(`admin_${tipo}`, data);

    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({error: errorMessage(error)}, {status: 400});
  }
}
