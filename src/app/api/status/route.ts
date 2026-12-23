import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Booleans only: which integrations are configured. */
export function GET() {
  return NextResponse.json(
    {
      gemini: Boolean(process.env.GEMINI_API_KEY),
      picovoice: Boolean(process.env.PICOVOICE_ACCESS_KEY),
      tavily: Boolean(process.env.WEB_SEARCH_API_KEY),
      accessCodeRequired: Boolean(process.env.GIZMO_ACCESS_CODE),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
