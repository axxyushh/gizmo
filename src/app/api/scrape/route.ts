import { z } from "zod";
import { ApiError, route } from "@/lib/security/api";
import { robotsAllows } from "@/lib/security/robots";
import { FetchBlocked, safeFetch } from "@/lib/security/safeFetch";
import { extractArticle } from "@/lib/tools/server/extract";

export const runtime = "nodejs";
export const maxDuration = 30;

async function checkRobots(url: URL) {
  let robots;
  try {
    robots = await safeFetch(new URL("/robots.txt", url).href, { maxBytes: 500_000, timeoutMs: 5000 });
  } catch (error) {
    if (error instanceof FetchBlocked) throw error;
    throw new ApiError(502, "Could not reach that site to check its robots rules.");
  }
  if (robots.status >= 500) throw new ApiError(502, "The site's robots rules are unavailable, so the page was not fetched.");
  if (robots.status === 200 && !robotsAllows(robots.body, url.pathname + url.search)) {
    throw new ApiError(403, "That site's robots.txt does not allow automated reading of this page.");
  }
}

export const POST = route("scrape", 15, async (req) => {
  const body = z.object({ url: z.string().max(2048) }).safeParse(await req.json().catch(() => null));
  if (!body.success) throw new ApiError(400, "Provide a URL.");
  try {
    const res = await safeFetch(body.data.url, { beforeRequest: checkRobots });
    if (res.status === 401 || res.status === 402 || res.status === 403) {
      throw new ApiError(403, "That page is restricted (login, paywall or blocked), so it was not read.");
    }
    if (res.status >= 400) throw new ApiError(502, `The page returned HTTP ${res.status}.`);
    if (!/text\/|application\/xhtml/i.test(res.contentType)) throw new ApiError(415, "That link is not a readable web page.");
    const page = /html/i.test(res.contentType)
      ? extractArticle(res.body)
      : { title: res.url, byline: "", text: res.body.slice(0, 12_000), truncated: res.body.length > 12_000 };
    if (!page.text) throw new ApiError(422, "No readable text was found. The page may need JavaScript to load.");
    return { url: res.url, ...page };
  } catch (error) {
    if (error instanceof FetchBlocked) throw new ApiError(400, error.message);
    throw error;
  }
});
