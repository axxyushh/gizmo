import { useSettings } from "@/stores/settings";

export async function api<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const code = useSettings.getState().accessCode;
  let res: Response;
  try {
    res = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json", ...(code ? { "x-gizmo-code": code } : {}) },
      body: JSON.stringify(body),
      signal,
    });
  } catch {
    throw new Error(navigator.onLine ? "Could not reach the Gizmo server." : "You appear to be offline.");
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !data) throw new Error(data?.error ?? `The server returned HTTP ${res.status}.`);
  return data;
}
