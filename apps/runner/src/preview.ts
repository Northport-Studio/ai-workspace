import { type BoxDriver, type BoxSpec, runInBox } from "./box/driver.ts";
import { RpcError } from "./rpc.ts";

/**
 * Link previews. The page is fetched **inside the workspace's box** — the
 * box has ordinary outbound access and nothing else, so a link to an
 * internal address reaches only what the workspace could reach anyway, and
 * never the runner host's own network position or the API's.
 */
export interface LinkPreview {
	url: string;
	title: string | null;
	description: string | null;
	/** Absolute https/http URL of the page's preview image. */
	image: string | null;
	site: string | null;
}

const MAX_BYTES = 512 * 1024;

/** Reads the head of a page: stdlib only, a size cap, a timeout, and nothing but http(s). */
const FETCH = `
import sys, urllib.request
url = sys.argv[1]
if not (url.startswith("http://") or url.startswith("https://")):
    sys.exit(2)
req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; YardLinkPreview/1.0)", "Accept": "text/html,application/xhtml+xml"})
with urllib.request.urlopen(req, timeout=10) as res:
    kind = res.headers.get("Content-Type", "")
    if "html" not in kind:
        sys.exit(3)
    sys.stdout.buffer.write((res.geturl() + "\\n").encode())
    sys.stdout.buffer.write(res.read(${MAX_BYTES}))
`;

const decode = (text: string) =>
	text
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#0?39;|&apos;/g, "'")
		.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
		.replace(/\s+/g, " ")
		.trim();

const clip = (text: string | null, max: number) => (text ? (text.length > max ? `${text.slice(0, max - 1)}…` : text) : null);

/** `<meta property|name="key" content="…">` in either attribute order. */
function meta(html: string, key: string): string | null {
	const tag = html.match(new RegExp(`<meta\\b[^>]*\\b(?:property|name)\\s*=\\s*["']${key}["'][^>]*>`, "i"))?.[0];
	const content = tag?.match(/\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i);
	const value = content?.[1] ?? content?.[2];
	return value ? decode(value) : null;
}

/** What a page says about itself. Pure: `html` is untrusted text and is only ever read. */
export function parsePreview(html: string, finalUrl: string): LinkPreview {
	const head = html.slice(0, MAX_BYTES);
	const title = meta(head, "og:title") ?? meta(head, "twitter:title") ?? (head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ? decode(head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)![1]!) : null);
	const rawImage = meta(head, "og:image") ?? meta(head, "og:image:url") ?? meta(head, "twitter:image");
	let image: string | null = null;
	if (rawImage) {
		try {
			const resolved = new URL(rawImage, finalUrl);
			if (resolved.protocol === "https:" || resolved.protocol === "http:") image = resolved.toString();
		} catch {
			image = null;
		}
	}
	let host: string | null = null;
	try {
		host = new URL(finalUrl).host;
	} catch {
		host = null;
	}
	return {
		url: finalUrl,
		title: clip(title, 200),
		description: clip(meta(head, "og:description") ?? meta(head, "description") ?? meta(head, "twitter:description"), 400),
		image: image && image.length <= 2000 ? image : null,
		site: clip(meta(head, "og:site_name"), 80) ?? host,
	};
}

export async function fetchPreview(driver: BoxDriver, spec: BoxSpec, url: string): Promise<LinkPreview> {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		throw new RpcError("invalid_url", "not a URL");
	}
	if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new RpcError("invalid_url", "only web addresses have previews");
	const res = await runInBox(driver, spec, ["python3", "-c", FETCH, parsed.toString()], { timeoutMs: 20_000, maxBytes: MAX_BYTES + 4096 });
	if (res.code !== 0) throw new RpcError("no_preview", "That page could not be read.");
	const newline = res.stdout.indexOf("\n");
	return parsePreview(res.stdout.slice(newline + 1), res.stdout.slice(0, newline) || parsed.toString());
}
