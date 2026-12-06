interface CrmResponse {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
}

// Habla con el Apps Script del CRM (la planilla). Solo corre del lado del servidor.
export async function callCrm(
  accion: string,
  data: Record<string, unknown> = {},
): Promise<CrmResponse> {
  if (!process.env.CRM_URL || !process.env.CRM_TOKEN) {
    throw new Error("El CRM todavía no está conectado a la planilla.");
  }

  const response = await fetch(process.env.CRM_URL, {
    method: "POST",
    headers: {"Content-Type": "text/plain;charset=utf-8"},
    body: JSON.stringify({...data, accion, token: process.env.CRM_TOKEN}),
    cache: "no-store",
    redirect: "follow",
  });

  if (!response.ok) throw new Error("La planilla no respondió.");

  const json = (await response.json().catch(() => null)) as CrmResponse | null;

  if (!json) throw new Error("La planilla respondió algo inesperado.");
  if (!json.ok) throw new Error(json.error || "No se pudo completar.");

  return json;
}

export function crmErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Algo salió mal. Probá de nuevo.";
}
