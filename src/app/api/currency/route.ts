import { z } from "zod";
import { ApiError, route } from "@/lib/security/api";

export const runtime = "nodejs";

const Code = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/);

export const POST = route("currency", 30, async (req) => {
  const body = z.object({ amount: z.number().finite().min(0).max(1e15), from: Code, to: Code }).safeParse(await req.json().catch(() => null));
  if (!body.success) throw new ApiError(400, "Provide an amount and two ISO currency codes.");
  const { amount, from, to } = body.data;
  if (from === to) return { amount, from, to, rate: 1, converted: amount, rate_date: null, note: "Same currency." };
  const res = await fetch(`https://api.frankfurter.dev/v1/latest?base=${from}&symbols=${to}`, { signal: AbortSignal.timeout(8000), cache: "no-store" });
  if (res.status === 404 || res.status === 422) throw new ApiError(400, `No published rate for ${from} to ${to}.`);
  if (!res.ok) throw new ApiError(502, `The exchange-rate service returned HTTP ${res.status}.`);
  const data = (await res.json()) as { date: string; rates?: Record<string, number> };
  const rate = data.rates?.[to];
  if (typeof rate !== "number") throw new ApiError(400, `No published rate for ${from} to ${to}.`);
  return {
    amount, from, to, rate,
    converted: Math.round(amount * rate * 100) / 100,
    rate_date: data.date,
    note: "Daily reference rate (Frankfurter). An estimate, not a transaction rate.",
  };
});
