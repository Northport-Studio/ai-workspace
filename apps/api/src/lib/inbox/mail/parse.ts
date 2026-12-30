/**
 * A small RFC 5322 / MIME reader for inbound mail (plan W, W30): headers (folded, RFC 2047 encoded words),
 * multipart trees, base64 and quoted-printable, charsets, attachments and forwarded messages. Enough for what
 * mail providers post; anything it cannot read becomes plain text rather than an error.
 */

export interface MailAddress {
	name: string | null;
	address: string;
}

export interface ParsedAttachment {
	name: string;
	type: string;
	size: number;
	content: Uint8Array;
	/** `Content-ID`, for inline images. */
	cid: string | null;
	inline: boolean;
}

export interface ParsedMail {
	from: MailAddress | null;
	to: MailAddress[];
	cc: MailAddress[];
	replyTo: MailAddress[];
	subject: string;
	messageId: string | null;
	inReplyTo: string | null;
	references: string[];
	date: Date | null;
	text: string;
	html: string | null;
	attachments: ParsedAttachment[];
	headers: Map<string, string[]>;
}

const enc = new TextEncoder();

function latin1(bytes: Uint8Array): string {
	let s = "";
	for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
	return s;
}

function bytesOf(binary: string): Uint8Array {
	const out = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i) & 0xff;
	return out;
}

function decodeCharset(bytes: Uint8Array, charset: string | null): string {
	const cs = (charset ?? "utf-8").toLowerCase().replace(/^"|"$/g, "");
	try {
		return new TextDecoder((cs === "us-ascii" || cs === "ascii" ? "utf-8" : cs) as ConstructorParameters<typeof TextDecoder>[0]).decode(bytes);
	} catch {
		return new TextDecoder("utf-8").decode(bytes);
	}
}

function base64Bytes(text: string): Uint8Array {
	const clean = text.replace(/[^A-Za-z0-9+/=]/g, "");
	try {
		return Uint8Array.from(Buffer.from(clean, "base64"));
	} catch {
		return enc.encode(text);
	}
}

function qpBytes(text: string, header = false): Uint8Array {
	const src = header ? text.replace(/_/g, " ") : text.replace(/=\r?\n/g, "");
	const out: number[] = [];
	for (let i = 0; i < src.length; i++) {
		const ch = src[i]!;
		if (ch === "=" && /^[0-9A-Fa-f]{2}$/.test(src.slice(i + 1, i + 3))) {
			out.push(parseInt(src.slice(i + 1, i + 3), 16));
			i += 2;
		} else out.push(...(src.charCodeAt(i) < 0x100 ? [src.charCodeAt(i)] : enc.encode(ch)));
	}
	return Uint8Array.from(out);
}

/** `=?utf-8?B?…?=` and `=?iso-8859-1?Q?…?=` words; adjacent encoded words join without the space between. */
export function decodeWords(value: string): string {
	return value.replace(/(=\?[^?]+\?[BbQq]\?[^?]*\?=)\s+(?==\?)/g, "$1").replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_m, cs: string, how: string, data: string) => decodeCharset(how.toUpperCase() === "B" ? base64Bytes(data) : qpBytes(data, true), cs.split("*")[0]!));
}

/** Header block → lower-case name → values, unfolded. */
function readHeaders(block: string): Map<string, string[]> {
	const map = new Map<string, string[]>();
	const lines = block.replace(/\r\n/g, "\n").replace(/\n[ \t]+/g, " ").split("\n");
	for (const line of lines) {
		const i = line.indexOf(":");
		if (i <= 0) continue;
		const name = line.slice(0, i).trim().toLowerCase();
		const list = map.get(name) ?? [];
		list.push(line.slice(i + 1).trim());
		map.set(name, list);
	}
	return map;
}

/** `text/plain; charset="utf-8"; name=a.txt` → value and params. RFC 2231 `name*=utf-8''…` is read too. */
export function headerParams(value: string | undefined): { value: string; params: Record<string, string> } {
	if (!value) return { value: "", params: {} };
	const parts = value.match(/(?:[^;"]+|"(?:[^"\\]|\\.)*")+/g) ?? [value];
	const params: Record<string, string> = {};
	for (const p of parts.slice(1)) {
		const i = p.indexOf("=");
		if (i < 0) continue;
		let key = p.slice(0, i).trim().toLowerCase();
		let v = p.slice(i + 1).trim().replace(/^"|"$/g, "").replace(/\\(.)/g, "$1");
		if (key.endsWith("*")) {
			key = key.replace(/\*\d*\*?$/, "");
			const m = /^([^']*)'[^']*'(.*)$/.exec(v);
			try {
				v = decodeURIComponent(m ? m[2]! : v);
			} catch {}
		} else key = key.replace(/\*\d+$/, "");
		params[key] = (params[key] ?? "") + decodeWords(v);
	}
	return { value: parts[0]!.trim().toLowerCase(), params };
}

/** `"Ann B" <ann@x.test>, bob@y.test` → addresses. Groups and comments are flattened. */
export function parseAddresses(value: string | undefined): MailAddress[] {
	if (!value) return [];
	const out: MailAddress[] = [];
	const items: string[] = [];
	let cur = "";
	let quoted = false;
	let angle = 0;
	for (const ch of decodeWords(value)) {
		if (ch === '"') quoted = !quoted;
		if (!quoted && ch === "<") angle++;
		if (!quoted && ch === ">") angle = Math.max(0, angle - 1);
		if (!quoted && !angle && (ch === "," || ch === ";")) {
			items.push(cur);
			cur = "";
		} else cur += ch;
	}
	items.push(cur);
	for (const raw of items) {
		const item = raw.replace(/^[^:<"]*:\s*/, (m) => (m.includes("@") ? m : "")).trim();
		if (!item) continue;
		const m = /^(.*?)<([^>]+)>/.exec(item);
		const address = (m ? m[2]! : item.replace(/\(.*?\)/g, "")).trim().toLowerCase();
		if (!/^[^\s@]+@[^\s@]+$/.test(address)) continue;
		const name = m ? m[1]!.trim().replace(/^"|"$/g, "").trim() || null : null;
		out.push({ name, address });
	}
	return out;
}

const ids = (value: string | undefined): string[] => (value ? [...value.matchAll(/<([^<>\s]+)>/g)].map((m) => m[1]!) : []);

interface Part {
	headers: Map<string, string[]>;
	body: string;
}

function split(raw: string): Part {
	const m = /\r?\n\r?\n/.exec(raw);
	if (!m) return { headers: readHeaders(raw), body: "" };
	return { headers: readHeaders(raw.slice(0, m.index)), body: raw.slice(m.index + m[0].length) };
}

function partBytes(part: Part): Uint8Array {
	const cte = (part.headers.get("content-transfer-encoding")?.[0] ?? "").toLowerCase().trim();
	if (cte === "base64") return base64Bytes(part.body);
	if (cte === "quoted-printable") return qpBytes(part.body);
	return bytesOf(part.body);
}

const MAX_DEPTH = 8;

/** Reads a raw message (bytes or a binary string). */
export function parseMail(input: Uint8Array | string): ParsedMail {
	const raw = typeof input === "string" ? input : latin1(input);
	const top = split(raw);
	const h = (name: string) => top.headers.get(name)?.[0];
	const mail: ParsedMail = {
		from: parseAddresses(h("from"))[0] ?? null,
		to: parseAddresses(top.headers.get("to")?.join(", ")),
		cc: parseAddresses(top.headers.get("cc")?.join(", ")),
		replyTo: parseAddresses(h("reply-to")),
		subject: decodeWords(h("subject") ?? "").trim(),
		messageId: ids(h("message-id"))[0] ?? (h("message-id")?.trim() || null),
		inReplyTo: ids(h("in-reply-to"))[0] ?? null,
		references: ids(top.headers.get("references")?.join(" ")),
		date: h("date") && !Number.isNaN(Date.parse(h("date")!)) ? new Date(h("date")!) : null,
		text: "",
		html: null,
		attachments: [],
		headers: top.headers,
	};
	const texts: string[] = [];
	const htmls: string[] = [];
	walk(top, mail, texts, htmls, 0);
	mail.text = texts.join("\n\n").trim();
	mail.html = htmls.length ? htmls.join("\n<hr>\n") : null;
	if (!mail.text && mail.html) mail.text = htmlToText(mail.html);
	return mail;
}

function walk(part: Part, mail: ParsedMail, texts: string[], htmls: string[], depth: number): void {
	const ct = headerParams(part.headers.get("content-type")?.[0] ?? "text/plain");
	const cd = headerParams(part.headers.get("content-disposition")?.[0]);
	const filename = cd.params.filename ?? ct.params.name ?? null;
	if (ct.value.startsWith("multipart/") && ct.params.boundary && depth < MAX_DEPTH) {
		const b = `--${ct.params.boundary}`;
		const pieces = part.body.split(new RegExp(`\\r?\\n?${b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
		// The first piece is the preamble, the last after `--boundary--` the epilogue.
		for (const piece of pieces.slice(1)) {
			if (piece.startsWith("--")) break;
			walk(split(piece.replace(/^[ \t]*\r?\n/, "")), mail, texts, htmls, depth + 1);
		}
		return;
	}
	const bytes = partBytes(part);
	const attachment = cd.value === "attachment" || (!!filename && !ct.value.startsWith("text/")) || (!ct.value.startsWith("text/") && ct.value !== "message/rfc822");
	if (ct.value === "message/rfc822" && depth < MAX_DEPTH) {
		const inner = parseMail(bytes);
		texts.push(`---------- Forwarded message ----------\nFrom: ${inner.from ? formatAddress(inner.from) : ""}\nSubject: ${inner.subject}\n\n${inner.text}`);
		mail.attachments.push({ name: filename ?? `${inner.subject || "message"}.eml`, type: "message/rfc822", size: bytes.length, content: bytes, cid: null, inline: false });
		mail.attachments.push(...inner.attachments);
		return;
	}
	if (attachment) {
		const cid = ids(part.headers.get("content-id")?.[0])[0] ?? null;
		mail.attachments.push({ name: filename ?? `attachment-${mail.attachments.length + 1}`, type: ct.value || "application/octet-stream", size: bytes.length, content: bytes, cid, inline: cd.value === "inline" });
		return;
	}
	const text = decodeCharset(bytes, ct.params.charset ?? null);
	if (ct.value === "text/html") htmls.push(text);
	else texts.push(text.replace(/\r\n/g, "\n"));
}


export const formatAddress = (a: MailAddress): string => (a.name ? `${a.name} <${a.address}>` : a.address);

/** Plain text from HTML, for a message without a text part. */
export function htmlToText(html: string): string {
	return html
		.replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "")
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
		.replace(/<[^>]+>/g, "")
		.replace(/&nbsp;/g, " ")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&amp;/g, "&")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

/** The new text of a reply, without the quoted history (`> …`, "On … wrote:"). */
export function stripQuoted(text: string): string {
	const lines = text.split("\n");
	const cut = lines.findIndex((l, i) => /^On .+ wrote:\s*$/.test(l) || (/^On .+/.test(l) && /wrote:\s*$/.test(lines[i + 1] ?? "")) || /^-{2,} ?Original Message ?-{2,}/i.test(l));
	const kept = (cut >= 0 ? lines.slice(0, cut) : lines).filter((l) => !l.startsWith(">"));
	return kept.join("\n").trim();
}
