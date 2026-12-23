import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const hits = new Map<string, number[]>();

/** Sliding window, per server instance. Use a shared store for strict global limits. */
export function rateLimit(key: string, limit: number, windowMs = 60_000, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) { hits.set(key, recent); return false; }
  recent.push(now);
  if (hits.size > 5000) hits.clear();
  hits.set(key, recent);
  return true;
}

function codeMatches(given: string, expected: string) {
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function guard(req: Request, name: string, limit: number) {
  const site = req.headers.get("sec-fetch-site");
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (site === "cross-site" || (origin && new URL(origin).host !== host)) throw new ApiError(403, "Cross-origin requests are not allowed.");
  const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (!rateLimit(`${name}:${ip}`, limit)) throw new ApiError(429, "Too many requests. Wait a minute and try again.");
  const expected = process.env.GIZMO_ACCESS_CODE;
  if (expected && !codeMatches(req.headers.get("x-gizmo-code") ?? "", expected)) {
    throw new ApiError(401, "This Gizmo is protected. Enter the access code in Settings, under Privacy.");
  }
}

/** Wraps a route so errors never leak stack traces or upstream details. */
export function route(name: string, limit: number, handler: (req: Request) => Promise<unknown>) {
  return async (req: Request) => {
    try {
      guard(req, name, limit);
      return NextResponse.json(await handler(req), { headers: { "cache-control": "no-store" } });
    } catch (error) {
      if (error instanceof ApiError) return NextResponse.json({ error: error.message }, { status: error.status });
      console.error(`[api/${name}]`, error instanceof Error ? `${error.name}: ${error.message.slice(0, 200)}` : "unknown");
      return NextResponse.json({ error: "The request failed on the server. Try again shortly." }, { status: 502 });
    }
  };
}
