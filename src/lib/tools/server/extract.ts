import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";

export interface Page { title: string; byline: string; text: string; truncated: boolean }

const LIMIT = 12_000;

/** Plain text only: extracted markup is never sent to the browser. */
export function extractArticle(html: string): Page {
  const { document } = parseHTML(html);
  for (const node of document.querySelectorAll("script,style,noscript,template,iframe,svg,nav,footer,aside,form")) node.remove();
  const fallbackTitle = document.querySelector("title")?.textContent ?? "";
  const fallbackText = document.body?.textContent ?? "";
  const article = new Readability(document.cloneNode(true) as unknown as Document).parse();
  const raw = (article?.textContent?.trim() ? article.textContent : fallbackText)
    .replace(/[^\S\n]+/g, " ")
    .replace(/\s*\n\s*(\n\s*)*/g, "\n")
    .trim();
  return {
    title: (article?.title || fallbackTitle).trim().slice(0, 300),
    byline: (article?.byline ?? "").trim().slice(0, 200),
    text: raw.slice(0, LIMIT),
    truncated: raw.length > LIMIT,
  };
}
