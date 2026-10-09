// Address classification + URL egress policy for flow steps. Steps executed
// on the shared admin runner pool must not be able to reach the runner
// host's own network (cloud metadata, loopback, RFC1918/ULA, link-local).
// Self-hosted runners are exempt — monitoring internal services on the
// customer's own network is the product, so `NetworkPolicy.allowPrivate`
// lets them through untouched.
//
import { lookup } from "node:dns/promises";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import type { LookupAddress, LookupOptions } from "node:dns";
import type { LookupFunction } from "node:net";

export type AddressClass =
  | "public"
  | "loopback"
  | "private"
  | "link_local"
  | "metadata"
  | "unspecified"
  | "multicast"
  | "reserved";

export interface NetworkPolicy {
  allowPrivate: boolean;
}

export const MAX_REDIRECTS = 5;

export type ResolveHost = (hostname: string) => Promise<LookupAddress[]>;

export interface PinnedRequest {
  url: URL;
  address: string;
  family: number;
  init: RequestInit;
}

export type SendPinnedRequest = (request: PinnedRequest) => Promise<Response>;

export interface SecureFetchOptions {
  resolve?: ResolveHost;
  send?: SendPinnedRequest;
  maxRedirects?: number;
}

function classifyIPv4(ip: string): AddressClass {
  const parts = ip.split(".").map((p) => Number(p));
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return "reserved";
  }
  const a = parts[0]!;
  const b = parts[1]!;

  if (ip === "169.254.169.254") return "metadata";
  if (ip === "255.255.255.255") return "reserved";

  if (a === 0) return "unspecified";
  if (a === 127) return "loopback";
  if (a === 10) return "private";
  if (a === 172 && b >= 16 && b <= 31) return "private";
  if (a === 192 && b === 168) return "private";
  if (a === 100 && b >= 64 && b <= 127) return "private"; // CGNAT 100.64/10
  if (a === 169 && b === 254) return "link_local";
  if (a >= 224 && a <= 239) return "multicast";
  if (a >= 240) return "reserved";

  return "public";
}

function classifyIPv6(ip: string): AddressClass {
  const normalized = ip.toLowerCase();

  // IPv4-mapped IPv6, e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1
  const mapped = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return classifyIPv4(mapped[1]!);
  const mappedHex = normalized.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const high = parseInt(mappedHex[1]!, 16);
    const low = parseInt(mappedHex[2]!, 16);
    return classifyIPv4(`${high >>> 8}.${high & 0xff}.${low >>> 8}.${low & 0xff}`);
  }

  if (normalized === "::" || normalized === "0:0:0:0:0:0:0:0") return "unspecified";
  if (normalized === "::1" || normalized === "0:0:0:0:0:0:0:1") return "loopback";

  if (normalized === "fd00:ec2::254") return "metadata";

  const firstGroup = normalized.split(":")[0] ?? "";
  const firstByte = firstGroup.length > 0 ? parseInt(firstGroup.padStart(4, "0").slice(0, 2), 16) : NaN;

  // fc00::/7 — first 7 bits are 1111 110x → first byte in [0xfc, 0xfd]
  if (firstByte === 0xfc || firstByte === 0xfd) return "private";
  // fe80::/10 — first 10 bits are 1111 1110 10 → covers fe80..febf
  if (firstByte === 0xfe) {
    const secondNibble = parseInt(firstGroup.padStart(4, "0")[2]!, 16);
    if (secondNibble >= 0x8 && secondNibble <= 0xb) return "link_local";
  }
  // ff00::/8 — multicast
  if (firstByte === 0xff) return "multicast";

  return "public";
}

export function classifyAddress(ip: string): AddressClass {
  if (ip.includes(":")) return classifyIPv6(ip);
  return classifyIPv4(ip);
}

export function isBlockedAddress(ip: string): boolean {
  return classifyAddress(ip) !== "public";
}

export function checkUrlShape(raw: string): { ok: true } | { ok: false; reason: string } {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "must be a valid URL" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, reason: "must use http or https" };
  }
  if (!url.hostname) {
    return { ok: false, reason: "must include a hostname" };
  }
  return { ok: true };
}

const IPV4_LITERAL_RE = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;

function isIpLiteral(host: string): boolean {
  return IPV4_LITERAL_RE.test(host) || host.includes(":");
}

export async function assertUrlAllowed(raw: string, policy: NetworkPolicy): Promise<void> {
  const shape = checkUrlShape(raw);
  if (!shape.ok) {
    throw new Error(`Blocked request to ${raw}: ${shape.reason}`);
  }
  if (policy.allowPrivate) return;

  const hostname = new URL(raw).hostname;
  // Strip IPv6 literal brackets, e.g. "[::1]" -> "::1", so classifyAddress
  // sees the bare address.
  const bareHost = hostname.startsWith("[") && hostname.endsWith("]")
    ? hostname.slice(1, -1)
    : hostname;

  const addresses = isIpLiteral(bareHost)
    ? [bareHost]
    : (await lookup(hostname, { all: true })).map((r) => r.address);

  for (const ip of addresses) {
    const cls = classifyAddress(ip);
    if (cls !== "public") {
      throw new Error(
        `Blocked request to ${hostname} (${cls} address ${ip}): checks on an official runner may not reach private, loopback or metadata addresses.`,
      );
    }
  }
}

function validateRequestUrl(raw: string): URL {
  const shape = checkUrlShape(raw);
  if (!shape.ok) throw new Error(`Blocked request to ${raw}: ${shape.reason}`);
  const url = new URL(raw);
  if (url.username || url.password) {
    throw new Error(`Blocked request to ${url.hostname}: URL credentials are not allowed`);
  }
  return url;
}

function bareHostname(url: URL): string {
  return url.hostname.startsWith("[") && url.hostname.endsWith("]")
    ? url.hostname.slice(1, -1)
    : url.hostname;
}

async function resolveApprovedAddress(url: URL, resolve: ResolveHost): Promise<LookupAddress> {
  const hostname = bareHostname(url);
  const answers = isIpLiteral(hostname)
    ? [{ address: hostname, family: hostname.includes(":") ? 6 : 4 }]
    : await resolve(hostname);
  if (answers.length === 0) throw new Error(`Blocked request to ${hostname}: DNS returned no addresses`);
  for (const answer of answers) {
    const cls = classifyAddress(answer.address);
    if (cls !== "public") {
      throw new Error(
        `Blocked request to ${hostname} (${cls} address ${answer.address}): checks on an official runner may not reach private, loopback or metadata addresses.`,
      );
    }
  }
  return answers[0]!;
}

async function bodyBytes(body: NonNullable<RequestInit["body"]> | null | undefined): Promise<Uint8Array | undefined> {
  if (body == null) return undefined;
  if (typeof body === "string") return new TextEncoder().encode(body);
  if (body instanceof URLSearchParams) return new TextEncoder().encode(body.toString());
  if (body instanceof Blob) return new Uint8Array(await body.arrayBuffer());
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  if (ArrayBuffer.isView(body)) return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
  throw new Error("Unsupported request body for secure transport");
}

/**
 * Node 20+/Bun enable Happy Eyeballs (`autoSelectFamily`) by default: the
 * connect path calls the custom lookup with `{ all: true }` and then sorts the
 * answers by family. Replying with the single-address `(address, family)` form
 * makes it call `.sort()` on a string — "results.sort is not a function".
 */
export function pinnedLookup(address: string, family: number): LookupFunction {
  return (_hostname, options, callback) => {
    if ((options as LookupOptions | undefined)?.all) {
      callback(null, [{ address, family }] as LookupAddress[]);
    } else {
      callback(null, address, family);
    }
  };
}

/** Connect to the approved IP while keeping the URL hostname for Host and TLS SNI. */
export const sendPinnedRequest: SendPinnedRequest = async ({ url, address, family, init }) => {
  const bytes = await bodyBytes(init.body);
  const headers = new Headers(init.headers);
  if (bytes && !headers.has("content-length")) headers.set("content-length", String(bytes.byteLength));
  const requestHeaders: Record<string, string> = {};
  headers.forEach((value, key) => { requestHeaders[key] = value; });

  return await new Promise<Response>((resolve, reject) => {
    const request = (url.protocol === "https:" ? httpsRequest : httpRequest)({
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || undefined,
      path: `${url.pathname}${url.search}`,
      method: init.method ?? "GET",
      headers: requestHeaders,
      servername: bareHostname(url),
      lookup: pinnedLookup(address, family),
      signal: init.signal ?? undefined,
    }, (response) => {
      const chunks: Uint8Array[] = [];
      response.on("data", (chunk: Uint8Array) => chunks.push(chunk));
      response.on("end", () => {
        const responseHeaders = new Headers();
        for (const [key, value] of Object.entries(response.headers)) {
          if (Array.isArray(value)) value.forEach((item) => responseHeaders.append(key, item));
          else if (value !== undefined) responseHeaders.set(key, value);
        }
        resolve(new Response(Buffer.concat(chunks), {
          status: response.statusCode ?? 500,
          statusText: response.statusMessage,
          headers: responseHeaders,
        }));
      });
    });
    request.on("error", reject);
    if (bytes) request.write(bytes);
    request.end();
  });
};

function redirectedInit(status: number, init: RequestInit, from: URL, to: URL): RequestInit {
  const headers = new Headers(init.headers);
  if (from.origin !== to.origin) {
    headers.delete("authorization");
    headers.delete("proxy-authorization");
    headers.delete("cookie");
  }
  const method = (init.method ?? "GET").toUpperCase();
  if (status === 303 || ((status === 301 || status === 302) && method === "POST")) {
    headers.delete("content-length");
    headers.delete("content-type");
    return { ...init, method: "GET", body: undefined, headers, redirect: "manual" };
  }
  return { ...init, headers, redirect: "manual" };
}

/** Shared-runner fetch: resolve once per hop, pin that address, and validate redirects. */
export async function secureFetch(
  raw: string,
  init: RequestInit,
  policy: NetworkPolicy,
  options: SecureFetchOptions = {},
): Promise<Response> {
  if (policy.allowPrivate) return fetch(raw, init);
  const resolve = options.resolve ?? (async (hostname) => lookup(hostname, { all: true }));
  const send = options.send ?? sendPinnedRequest;
  const maxRedirects = options.maxRedirects ?? MAX_REDIRECTS;
  let url = validateRequestUrl(raw);
  let requestInit: RequestInit = { ...init, redirect: "manual" };

  for (let redirects = 0; ; redirects++) {
    const approved = await resolveApprovedAddress(url, resolve);
    const response = await send({ url, address: approved.address, family: approved.family, init: requestInit });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get("location");
    if (!location) return response;
    if (redirects >= maxRedirects) throw new Error(`Blocked request: redirect limit of ${maxRedirects} exceeded`);
    const next = validateRequestUrl(new URL(location, url).toString());
    requestInit = redirectedInit(response.status, requestInit, url, next);
    url = next;
  }
}
