import type {NextRequest} from "next/server";

import {createHash, createHmac, timingSafeEqual} from "crypto";

// Dos niveles de acceso:
//  - "admin":  Agus y el dueño (ven todo, incluidos los cobros).
//  - "equipo": el personal (ven lo operativo, sin importes).
export type Rol = "admin" | "equipo";
export type Panel = "admin" | "equipo";

export const PANEL_COOKIE = "aibeh_panel";
export const PANEL_SESSION_SECONDS = 60 * 60 * 24 * 30;

const MAX_FAILURES = 8;
const LOCK_MS = 15 * 60 * 1000;

const failures = new Map<string, {count: number; until: number}>();

function sha(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(sha(a), sha(b));
}

function pinDe(rol: Rol): string {
  return (rol === "admin" ? process.env.PANEL_ADMIN_PIN : process.env.PANEL_EQUIPO_PIN) || "";
}

export function isPanelConfigured(): boolean {
  return Boolean(process.env.PANEL_SECRET && process.env.PANEL_ADMIN_PIN && process.env.PANEL_EQUIPO_PIN);
}

// La firma depende del PIN de cada nivel: si cambiás un PIN, se cierran las sesiones de ese nivel.
function firma(rol: Rol): string {
  return createHmac("sha256", process.env.PANEL_SECRET || "").update(`panel:${rol}:${pinDe(rol)}`).digest("hex");
}

export function cookieValue(rol: Rol): string {
  return `${rol}.${firma(rol)}`;
}

export function rolDeCookie(value: string | undefined): Rol | null {
  if (!isPanelConfigured() || !value) return null;

  const rol = value.split(".")[0];

  if (rol !== "admin" && rol !== "equipo") return null;

  return safeEqual(value, cookieValue(rol)) ? rol : null;
}

export function rolDe(request: NextRequest): Rol | null {
  return rolDeCookie(request.cookies.get(PANEL_COOKIE)?.value);
}

// /admin solo acepta el PIN de admin. /equipo acepta el del personal y también el de admin.
export function rolPorPin(pin: string, panel: Panel): Rol | null {
  if (!isPanelConfigured()) return null;

  const esAdmin = safeEqual(pin, process.env.PANEL_ADMIN_PIN || "");
  const esEquipo = safeEqual(pin, process.env.PANEL_EQUIPO_PIN || "");

  if (panel === "admin") return esAdmin ? "admin" : null;

  return esEquipo ? "equipo" : esAdmin ? "admin" : null;
}

// Freno básico contra adivinar el PIN (en memoria: alcanza para frenar intentos seguidos).
export function isLocked(ip: string): boolean {
  const entry = failures.get(ip);

  if (!entry) return false;
  if (entry.until && entry.until > Date.now()) return true;
  if (entry.until && entry.until <= Date.now()) failures.delete(ip);

  return false;
}

export function registerFailure(ip: string): void {
  const entry = failures.get(ip) || {count: 0, until: 0};

  entry.count += 1;
  if (entry.count >= MAX_FAILURES) {
    entry.until = Date.now() + LOCK_MS;
    entry.count = 0;
  }
  failures.set(ip, entry);
}

export function clearFailures(ip: string): void {
  failures.delete(ip);
}

export function getIp(headers: Headers): string {
  return headers.get("x-forwarded-for")?.split(",")[0].trim() || "desconocida";
}
