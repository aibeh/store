import type {NextRequest} from "next/server";

import {NextResponse} from "next/server";

import {callEntregas, postEntregas} from "@/lib/entregas";
import {rolDe} from "@/lib/panel";

export const dynamic = "force-dynamic";

export const maxDuration = 60;

const SIN_CACHE = {headers: {"Cache-Control": "no-store"}};
const DEL_EQUIPO = ["turno_guardar", "turno_borrar"];
const DE_ADMIN = [
  "valor_hora",
  "personal_pagar",
  "personal_deshacer",
  "personal_cerrar_pend",
  "personal_pagar_pend",
  "personal_reabrir",
];

type Fila = Record<string, unknown>;

// Para el personal: sin valores por hora ni importes. Se sacan en el servidor.
function paraRol(data: Fila, admin: boolean): Fila {
  if (admin) return {...data, admin};

  const filas = (valor: unknown): Fila[] => (Array.isArray(valor) ? (valor as Fila[]) : []);

  return {
    ok: data.ok,
    hoy: data.hoy,
    admin,
    personas: filas(data.personas).map((p) => ({nombre: p.nombre})),
    turnos: filas(data.turnos).map((t) => ({
      id: t.id,
      fecha: t.fecha,
      nombre: t.nombre,
      entrada: t.entrada,
      salida: t.salida,
      minutos: t.minutos,
      pagado: t.pagado,
      cerrado: Boolean(t.cerrado),
    })),
  };
}

function fallo(error: unknown) {
  const message = error instanceof Error ? error.message : "Sin conexión con la planilla.";

  return NextResponse.json({error: message}, {status: 502});
}

export async function GET(request: NextRequest) {
  const rol = rolDe(request);

  if (!rol) return NextResponse.json({error: "No autorizado."}, {status: 401});

  try {
    const data = await callEntregas({accion: "horarios"});

    return NextResponse.json(paraRol(data, rol === "admin"), SIN_CACHE);
  } catch (error) {
    return fallo(error);
  }
}

// El equipo carga y corrige horarios; el valor por hora y los pagos son solo de administración.
export async function POST(request: NextRequest) {
  const rol = rolDe(request);

  if (!rol) return NextResponse.json({error: "No autorizado."}, {status: 401});

  const body = (await request.json().catch(() => null)) as Fila | null;
  const accion = String(body?.accion || "");

  if (!DEL_EQUIPO.includes(accion) && !DE_ADMIN.includes(accion)) {
    return NextResponse.json({error: "Faltan datos."}, {status: 400});
  }
  if (DE_ADMIN.includes(accion) && rol !== "admin") {
    return NextResponse.json({error: "Sin permiso."}, {status: 403});
  }

  const texto = (clave: string) => String(body?.[clave] ?? "").slice(0, 40);

  try {
    const data = await postEntregas({
      accion,
      id: texto("id"),
      nombre: texto("nombre"),
      fecha: texto("fecha"),
      entrada: texto("entrada"),
      salida: texto("salida"),
      valor: Number(body?.valor),
      valorHora: Number(body?.valorHora),
      minutos: Number(body?.minutos),
      desde: texto("desde"),
      hasta: texto("hasta"),
      mes: texto("mes"),
      semana: Number(body?.semana),
      pagoId: texto("pagoId"),
      pendId: texto("pendId"),
      total: Number(body?.total),
    });

    return NextResponse.json(
      {ok: true, mensaje: data.mensaje, datos: paraRol(data.datos as Fila, rol === "admin")},
      SIN_CACHE,
    );
  } catch (error) {
    return fallo(error);
  }
}
