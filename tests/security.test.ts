import { afterEach, describe, expect, it, vi } from "vitest";
import { rateLimit } from "@/lib/security/api";
import { robotsAllows } from "@/lib/security/robots";
import { assertFetchable, isPublicAddress, safeFetch } from "@/lib/security/safeFetch";
import { parseWebUrl } from "@/lib/security/url";
import { extractArticle } from "@/lib/tools/server/extract";

describe("URL validation", () => {
  it("accepts web links only", () => {
    expect(parseWebUrl("example.com/a")?.href).toBe("https://example.com/a");
    for (const bad of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,x", "http://user:pw@example.com", "localhost", "", "a b.com"]) {
      expect(parseWebUrl(bad), bad).toBeNull();
    }
  });
});

describe("SSRF protection", () => {
  it.each([
    "127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "224.0.0.1",
    "::1", "::", "fc00::1", "fd12::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "64:ff9b::7f00:1", "2002:7f00:1::",
  ])("blocks %s", (ip) => expect(isPublicAddress(ip)).toBe(false));

  it("allows public addresses", () => {
    expect(isPublicAddress("93.184.216.34")).toBe(true);
    expect(isPublicAddress("2606:4700:4700::1111")).toBe(true);
  });

  it("rejects internal hosts, odd ports and encoded loopback", () => {
    for (const bad of ["http://2130706433/", "http://0x7f.1/", "http://[::1]/", "http://metadata.google.internal/", "http://localhost./", "http://example.com:8080/"]) {
      const url = parseWebUrl(bad);
      if (url) expect(() => assertFetchable(url), bad).toThrow();
    }
  });

  it("refuses before connecting, including via a DNS name for loopback", async () => {
    await expect(safeFetch("http://127.0.0.1/")).rejects.toThrow(/public internet/);
    await expect(safeFetch("http://169.254.169.254/latest/meta-data/")).rejects.toThrow(/public internet/);
    await expect(safeFetch("http://localhost.localdomain/")).rejects.toThrow();
  });
});

describe("robots.txt", () => {
  const txt = "User-agent: *\nDisallow: /private\nAllow: /private/open\nDisallow: /*.pdf$\n\nUser-agent: other\nDisallow: /";
  it("applies the longest matching rule", () => {
    expect(robotsAllows(txt, "/")).toBe(true);
    expect(robotsAllows(txt, "/private/x")).toBe(false);
    expect(robotsAllows(txt, "/private/open/y")).toBe(true);
    expect(robotsAllows(txt, "/a/b.pdf")).toBe(false);
    expect(robotsAllows(txt, "/a/b.pdf?x=1")).toBe(true);
  });
});

it("extracts article text without scripts or navigation", () => {
  const para = "Gizmo reads the main body of an article and ignores the rest of the page. ".repeat(12);
  const page = extractArticle(`<html><head><title>Test page</title></head><body><nav>Home Shop</nav><article><h1>Test page</h1><p>${para}</p></article><script>alert("x")</script><footer>Legal</footer></body></html>`);
  expect(page.title).toBe("Test page");
  expect(page.text).toContain("main body");
  expect(page.text).not.toMatch(/alert|Home Shop|Legal|</);
});

it("rate limits within a window", () => {
  expect([1, 2, 3].map(() => rateLimit("k", 2, 1000, 10))).toEqual([true, true, false]);
  expect(rateLimit("k", 2, 1000, 2000)).toBe(true);
});

describe("API routes", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    new Request("http://localhost/api", { method: "POST", headers: { host: "localhost", ...headers }, body: JSON.stringify(body) });

  it("reports missing setup instead of faking a reply", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("WEB_SEARCH_API_KEY", "");
    for (const [path, body] of [["session/live", {}], ["search", { query: "news" }], ["wakeword", {}]] as const) {
      const { POST } = await import(`@/app/api/${path}/route`);
      const res = await POST(post(body));
      expect(res.status, path).toBe(503);
      expect((await res.json()).error).toMatch(/KEY/);
    }
  });

  it("enforces the access code and blocks cross-origin calls", async () => {
    vi.stubEnv("GIZMO_ACCESS_CODE", "s3cret");
    const { POST } = await import("@/app/api/currency/route");
    expect((await POST(post({ amount: 1, from: "USD", to: "USD" }))).status).toBe(401);
    expect((await POST(post({ amount: 1, from: "USD", to: "USD" }, { "x-gizmo-code": "s3cret" }))).status).toBe(200);
    expect((await POST(post({}, { origin: "https://evil.example", "x-gizmo-code": "s3cret" }))).status).toBe(403);
  });

  it("returns the provider's rate and date, and hides upstream failures", async () => {
    const { POST } = await import("@/app/api/currency/route");
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ date: "2026-12-16", rates: { INR: 90 } })));
    expect(await (await POST(post({ amount: 2, from: "usd", to: "inr" }))).json()).toMatchObject({ converted: 180, rate_date: "2026-12-16" });
    vi.stubGlobal("fetch", async () => { throw new Error("secret-internal-detail"); });
    const failed = await POST(post({ amount: 2, from: "USD", to: "INR" }));
    expect(failed.status).toBe(502);
    expect(await failed.text()).not.toContain("secret-internal-detail");
  });

  it("refuses to scrape private addresses", async () => {
    const { POST } = await import("@/app/api/scrape/route");
    const res = await POST(post({ url: "http://192.168.0.1/admin" }));
    expect(res.status).toBe(400);
  });
});
