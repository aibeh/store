import type {NextRequest} from "next/server";

import {NextResponse} from "next/server";

import {callEntregas, postEntregas} from "@/lib/entregas";
import {rolDe} from "@/lib/panel";

export const dynamic = "force-dynamic";

export const maxDuration = 60;

const SIN_CACHE = {headers: {"Cache-Control": "no-store"}};
const ACCIONES = ["guardar", "hecho", "borrar", "orden"];

// Tareas y objetivos del negocio. Solo administración.
function sinPermiso(request: NextRequest) {
  const rol = rolDe(request);

  if (!rol) return NextResponse.json({error: "No autorizado."}, {status: 401});
  if (rol !== "admin") return NextResponse.json({error: "Sin permiso."}, {status: 403});

  return null;
}

function fallo(error: unknown) {
  const message = error instanceof Error ? error.message : "Sin conexión con la planilla.";

  return NextResponse.json({error: message}, {status: 502});
}

export async function GET(request: NextRequest) {
  const no = sinPermiso(request);

  if (no) return no;

  try {
    return NextResponse.json(await callEntregas({accion: "tareas"}), SIN_CACHE);
  } catch (error) {
    return fallo(error);
  }
}

export async function POST(request: NextRequest) {
  const no = sinPermiso(request);

  if (no) return no;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const accion = String(body?.accion || "");

  if (!ACCIONES.includes(accion)) return NextResponse.json({error: "Faltan datos."}, {status: 400});

  const texto = (clave: string, largo: number) => String(body?.[clave] ?? "").slice(0, largo);

  try {
    const data = await postEntregas({
      accion: `tarea_${accion}`,
      id: texto("id", 60),
      tipo: texto("tipo", 20),
      titulo: texto("titulo", 200),
      area: texto("area", 60),
      prioridad: texto("prioridad", 20),
      resp: texto("resp", 20),
      fecha: texto("fecha", 10),
      dia: Number(body?.dia),
      nota: texto("nota", 700),
      hecho: body?.hecho === true,
      semana: texto("semana", 10),
      ids: Array.isArray(body?.ids)
        ? body.ids.slice(0, 300).map((id) => String(id).slice(0, 60))
        : [],
    });

    return NextResponse.json(data, SIN_CACHE);
  } catch (error) {
    return fallo(error);
  }
}
