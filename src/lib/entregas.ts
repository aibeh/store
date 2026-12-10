interface EntregasResponse {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
}

// El script viejo contesta "accion no soportada" cuando todavía no se pegó el código nuevo.
function motivo(error: string | undefined, porDefecto: string): string {
  if (error === "accion no soportada") return "Falta actualizar el script en la planilla.";

  return error || porDefecto;
}

// Habla con el Apps Script de entregas (la planilla). Solo corre del lado del servidor.
export async function callEntregas(params: Record<string, string>): Promise<EntregasResponse> {
  if (!process.env.ENTREGAS_URL || !process.env.ENTREGAS_TOKEN) {
    throw new Error("Entregas todavía no está conectada a la planilla.");
  }

  const url = new URL(process.env.ENTREGAS_URL);

  url.searchParams.set("token", process.env.ENTREGAS_TOKEN || "");
  Object.entries(params).forEach(([key, value]) => {
    url.searchParams.set(key, value);
  });

  const response = await fetch(url.toString(), {cache: "no-store", redirect: "follow"});

  if (!response.ok) throw new Error("La planilla no respondió.");

  const data = (await response.json()) as EntregasResponse;

  if (!data.ok) throw new Error(motivo(data.error, "Error al leer la planilla."));

  return data;
}

// Marcar o desmarcar un pago en el Libro Diario. Solo corre del lado del servidor.
export async function postEntregas(body: Record<string, unknown>): Promise<EntregasResponse> {
  if (!process.env.ENTREGAS_URL || !process.env.ENTREGAS_TOKEN) {
    throw new Error("Entregas todavía no está conectada a la planilla.");
  }

  const response = await fetch(process.env.ENTREGAS_URL, {
    method: "POST",
    headers: {"Content-Type": "text/plain;charset=utf-8"},
    body: JSON.stringify({...body, token: process.env.ENTREGAS_TOKEN}),
    cache: "no-store",
    redirect: "follow",
  });

  if (!response.ok) throw new Error("La planilla no respondió.");

  const data = (await response.json()) as EntregasResponse;

  if (!data.ok) throw new Error(motivo(data.error, "No se pudo guardar en la planilla."));

  return data;
}

// Para el personal: se sacan los cobros ANTES de mandar los datos al navegador
// (no alcanza con esconderlos en la pantalla).
export function sinCobros(data: EntregasResponse): EntregasResponse {
  const quitar = (filas: unknown): unknown[] =>
    Array.isArray(filas)
      ? filas.map((fila) => ({...(fila as Record<string, unknown>), pago: [], cobros: []}))
      : [];
  const totales = (data.totales || {}) as {entregas?: number};

  return {
    ...data,
    paradas: quitar(data.paradas),
    fuera: quitar(data.fuera),
    totales: {entregas: totales.entregas ?? 0},
  };
}
