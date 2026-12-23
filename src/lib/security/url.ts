/** Shared by client and server: only plain web links without embedded credentials. */
export function parseWebUrl(input: string): URL | null {
  const text = input.trim();
  if (!text || text.length > 2048 || /[\u0000-\u001f\s]/.test(text)) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password || !url.hostname.includes(".") && !url.hostname.startsWith("[")) return null;
    return url;
  } catch {
    return null;
  }
}
