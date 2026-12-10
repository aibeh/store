import type {NextRequest} from "next/server";
import type {Rol} from "@/lib/panel";

import {NextResponse} from "next/server";

import {callEntregas, postEntregas} from "@/lib/entregas";
import {rolDe} from "@/lib/panel";

export const dynamic = "force-dynamic";

export const maxDuration = 60;

const SIN_CACHE = {headers: {"Cache-Control": "no-store"}};

// El personal nunca recibe precios: se sacan acá, en el servidor.
function paraRol(data: Record<string, unknown>, rol: Rol) {
  return {...data, admin: rol === "admin", precios: rol === "admin" ? data.precios : []};
}

function falla(error: unknown, porDefecto: string) {
  const message = error instanceof Error ? error.message : porDefecto;

  return NextResponse.json({error: message}, {status: 502});
}

// Historial de lo que llevó cada preparación.
export async function GET(request: NextRequest) {
  const rol = rolDe(request);

  if (!rol) return NextResponse.json({error: "No autorizado."}, {status: 401});

  try {
    return NextResponse.json(paraRol(await callEntregas({accion: "orga"}), rol), SIN_CACHE);
  } catch (error) {
    return falla(error, "No se pudo leer la planilla.");
  }
}

// "guardar" una preparación (cocina y administración) o un "precio" (solo administración).
export async function POST(request: NextRequest) {
  const rol = rolDe(request);

  if (!rol) return NextResponse.json({error: "No autorizado."}, {status: 401});

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const accion = String(body?.accion || "");

  if (accion !== "guardar" && accion !== "precio") {
    return NextResponse.json({error: "Faltan datos."}, {status: 400});
  }

  if (accion === "precio" && rol !== "admin") {
    return NextResponse.json({error: "Sin permiso."}, {status: 403});
  }

  const pedido =
    accion === "precio"
      ? {
          accion: "orga_precio",
          ingrediente: String(body?.ingrediente || "").slice(0, 60),
          unidad: String(body?.unidad || "").slice(0, 20),
          precio: Number(body?.precio),
        }
      : {
          accion: "orga_guardar",
          mes: String(body?.mes || "").slice(0, 20),
          semana: Number(body?.semana),
          plato: String(body?.plato || "").slice(0, 200),
          viandas: Number(body?.viandas),
          reemplaza: Number(body?.reemplaza) || 0,
          items: (Array.isArray(body?.items) ? body.items.slice(0, 40) : []).map((x) => {
            const item = (x || {}) as Record<string, unknown>;

            return {
              ingrediente: String(item.ingrediente || "").slice(0, 60),
              cantidad: Number(item.cantidad),
              unidad: String(item.unidad || "").slice(0, 20),
              resultado: String(item.resultado || "").slice(0, 10),
            };
          }),
        };

  try {
    const data = await postEntregas(pedido);

    return NextResponse.json(paraRol(data.datos as Record<string, unknown>, rol), SIN_CACHE);
  } catch (error) {
    return falla(error, "No se pudo guardar en la planilla.");
  }
}
