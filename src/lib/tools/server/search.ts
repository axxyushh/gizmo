import { GoogleGenAI } from "@google/genai";
import { ApiError } from "@/lib/security/api";
import { parseWebUrl } from "@/lib/security/url";
import type { Source } from "@/types";

export interface SearchResult {
  provider: "tavily" | "google";
  summary: string;
  results: (Source & { snippet: string })[];
}

const clean = (items: (Source & { snippet: string })[]) => items.filter((i) => parseWebUrl(i.url)).slice(0, 6);

async function tavily(query: string, key: string): Promise<SearchResult> {
  const res = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({ query, max_results: 6, search_depth: "basic" }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new ApiError(502, `The search provider returned an error (${res.status}).`);
  const data = (await res.json()) as { results?: { title?: string; url?: string; content?: string }[] };
  return {
    provider: "tavily",
    summary: "",
    results: clean((data.results ?? []).map((r) => ({ title: r.title ?? r.url ?? "", url: r.url ?? "", snippet: (r.content ?? "").slice(0, 700) }))),
  };
}

async function google(query: string, key: string): Promise<SearchResult> {
  const ai = new GoogleGenAI({ apiKey: key });
  const res = await ai.models.generateContent({
    model: process.env.GEMINI_TEXT_MODEL || "gemini-3.8-flash",
    contents: `Search the web and summarise the findings in under 150 words: ${query}`,
    config: { tools: [{ googleSearch: {} }], abortSignal: AbortSignal.timeout(20_000) },
  });
  const chunks = res.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const results = clean(chunks.flatMap((c) => (c.web?.uri ? [{ title: c.web.title || c.web.uri, url: c.web.uri, snippet: "" }] : [])));
  // No grounding chunks means the model answered from memory; that is not a search result.
  if (!results.length) throw new ApiError(502, "The search returned no sources. Try rephrasing.");
  return { provider: "google", summary: res.text ?? "", results };
}

export function search(query: string): Promise<SearchResult> {
  const own = process.env.WEB_SEARCH_API_KEY;
  if (own) return tavily(query, own);
  const gemini = process.env.GEMINI_API_KEY;
  if (gemini) return google(query, gemini);
  throw new ApiError(503, "Web search needs WEB_SEARCH_API_KEY or GEMINI_API_KEY on the server.");
}
