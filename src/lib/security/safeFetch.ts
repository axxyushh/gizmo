import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import ipaddr from "ipaddr.js";
import { parseWebUrl } from "./url";

export class FetchBlocked extends Error {}

/** True only for globally routable unicast addresses. */
export function isPublicAddress(address: string): boolean {
  try {
    // process() unwraps IPv4-mapped IPv6 (::ffff:127.0.0.1).
    const ip = ipaddr.process(address.replace(/^\[|\]$/g, ""));
    return ip.range() === "unicast";
  } catch {
    return false;
  }
}

export function assertFetchable(url: URL) {
  if (url.port && url.port !== "80" && url.port !== "443") throw new FetchBlocked("Only ports 80 and 443 are allowed.");
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  if (host === "localhost" || /\.(localhost|local|internal|home|lan|arpa)$/.test(host)) {
    throw new FetchBlocked("Internal hosts are not allowed.");
  }
  if (ipaddr.isValid(host) && !isPublicAddress(host)) throw new FetchBlocked("That address is not on the public internet.");
}

// The check happens inside the socket's own lookup, so the address that was
// validated is the address that gets connected to (no DNS rebinding window).
const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses: LookupAddress[]) => {
    if (error) return callback(error, "", 4);
    if (!addresses.length || addresses.some((a) => !isPublicAddress(a.address))) {
      return callback(new FetchBlocked("That host resolves to a private address."), "", 4);
    }
    if (options.all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, addresses);
    callback(null, addresses[0]!.address, addresses[0]!.family);
  });
};

export interface SafeResponse { status: number; url: string; contentType: string; body: string }

interface Options { maxBytes?: number; timeoutMs?: number; maxRedirects?: number; beforeRequest?: (url: URL) => Promise<void> }

function request(url: URL, maxBytes: number, signal: AbortSignal) {
  return new Promise<{ status: number; location?: string; contentType: string; body: string }>((resolve, reject) => {
    const transport = url.protocol === "https:" ? https : http;
    const req = transport.request(
      url,
      {
        lookup: guardedLookup,
        signal,
        agent: false,
        headers: {
          "user-agent": "GizmoReader/1.0",
          accept: "text/html,application/xhtml+xml,text/plain;q=0.9",
          "accept-encoding": "gzip, deflate, br",
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const contentType = String(res.headers["content-type"] ?? "");
        const location = res.headers.location;
        if (status >= 300 && status < 400 && location) {
          res.destroy();
          return resolve({ status, location, contentType, body: "" });
        }
        const encoding = res.headers["content-encoding"];
        const stream =
          encoding === "gzip" ? res.pipe(createGunzip())
          : encoding === "br" ? res.pipe(createBrotliDecompress())
          : encoding === "deflate" ? res.pipe(createInflate())
          : res;
        const chunks: Buffer[] = [];
        let size = 0;
        stream.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            req.destroy();
            return reject(new FetchBlocked("That page is too large to read."));
          }
          chunks.push(chunk);
        });
        stream.on("end", () => {
          const charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? "utf-8";
          let decoder: TextDecoder;
          try { decoder = new TextDecoder(charset); } catch { decoder = new TextDecoder(); }
          resolve({ status, contentType, body: decoder.decode(Buffer.concat(chunks)) });
        });
        stream.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end();
  });
}

export async function safeFetch(input: string, options: Options = {}): Promise<SafeResponse> {
  const { maxBytes = 2_000_000, timeoutMs = 10_000, maxRedirects = 3, beforeRequest } = options;
  const signal = AbortSignal.timeout(timeoutMs);
  let url = parseWebUrl(input);
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!url) throw new FetchBlocked("That is not a valid web address.");
    assertFetchable(url);
    await beforeRequest?.(url);
    const res = await request(url, maxBytes, signal);
    if (!res.location) return { status: res.status, url: url.href, contentType: res.contentType, body: res.body };
    url = parseWebUrl(new URL(res.location, url).href);
  }
  throw new FetchBlocked("Too many redirects.");
}
