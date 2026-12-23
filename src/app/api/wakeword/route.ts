import { ApiError, route } from "@/lib/security/api";

export const runtime = "nodejs";

/**
 * Porcupine's web SDK runs in the browser and needs the AccessKey there, so
 * this hands it out only to same-origin callers who pass the access code.
 */
export const POST = route("wakeword", 10, async () => {
  const accessKey = process.env.PICOVOICE_ACCESS_KEY;
  if (!accessKey) throw new ApiError(503, "Wake word needs PICOVOICE_ACCESS_KEY on the server.");
  return { accessKey };
});
