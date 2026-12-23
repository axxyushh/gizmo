import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { DEFAULT_LIVE_MODEL, liveConfig } from "@/lib/gemini/config";
import { ApiError, route } from "@/lib/security/api";

export const runtime = "nodejs";

const Body = z.object({ voice: z.string().max(40).default("Puck"), handle: z.string().max(4096).optional() });
const API_VERSION = "v1beta";

/** Mints a single-use, short-lived token with the session config locked in. */
export const POST = route("session", 20, async (req) => {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new ApiError(503, "Add GEMINI_API_KEY to .env.local and restart the server to talk to Gizmo.");
  const body = Body.safeParse(await req.json().catch(() => ({})));
  if (!body.success) throw new ApiError(400, "Invalid session request.");

  const model = process.env.GEMINI_LIVE_MODEL || DEFAULT_LIVE_MODEL;
  const ai = new GoogleGenAI({ apiKey: key, httpOptions: { apiVersion: API_VERSION } });
  const now = Date.now();
  try {
    const token = await ai.authTokens.create({
      config: {
        uses: 1,
        expireTime: new Date(now + 30 * 60_000).toISOString(),
        newSessionExpireTime: new Date(now + 60_000).toISOString(),
        liveConnectConstraints: { model, config: liveConfig(body.data.voice, body.data.handle) },
      },
    });
    return { token: token.name, model, apiVersion: API_VERSION };
  } catch (error) {
    const status = (error as { status?: number }).status;
    console.error("[api/session] token request failed", status ?? "");
    if (status === 401 || status === 403 || status === 400) {
      throw new ApiError(502, "Google rejected the request. Check that GEMINI_API_KEY is valid and has Live API access.");
    }
    if (status === 429) throw new ApiError(429, "The Gemini quota for this key is used up for now.");
    throw new ApiError(502, "Could not reach the Gemini service.");
  }
});
