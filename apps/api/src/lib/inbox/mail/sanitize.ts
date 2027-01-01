/**
 * Client mail HTML, made safe once on arrival (plan W, W30): an allowlist of tags and attributes, nothing that runs
 * (scripts, event handlers, `javascript:` links, forms, frames, styles), and no remote images by default (their
 * address is kept in `data-remote-src` so the reader can choose to load them). Inline images (`cid:`) stay. The
 * result is at most `MAX_HTML` bytes; longer mail keeps its text part only.
 */

export const MAX_HTML = 1024 * 1024;

const ALLOWED = new Set(["a", "abbr", "b", "blockquote", "br", "caption", "center", "code", "col", "colgroup", "dd", "del", "div", "dl", "dt", "em", "font", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i", "img", "ins", "kbd", "li", "ol", "p", "pre", "q", "s", "small", "span", "strike", "strong", "sub", "sup", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "u", "ul"]);
/** Dropped with everything inside them. */
const DROP_WITH_CONTENT = new Set(["script", "style", "head", "title", "iframe", "frame", "frameset", "object", "embed", "applet", "noscript", "template", "svg", "math", "form", "textarea", "select", "button", "base", "link", "meta"]);
const VOID = new Set(["br", "hr", "img", "col"]);
const ATTRS: Record<string, Set<string>> = {
	"*": new Set(["title", "dir", "lang", "align", "valign", "width", "height"]),
	a: new Set(["href", "name"]),
	img: new Set(["src", "alt"]),
	td: new Set(["colspan", "rowspan"]),
	th: new Set(["colspan", "rowspan", "scope"]),
	table: new Set(["border", "cellpadding", "cellspacing"]),
	font: new Set(["color", "size", "face"]),
	ol: new Set(["start", "type"]),
};

const escapeText = (s: string) => s.replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (s: string) => s.replace(/&(?![a-zA-Z]+;|#\d+;|#x[0-9a-fA-F]+;)/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function decodeEntities(s: string): string {
	return s.replace(/&#(\d+);?/g, (_m, n: string) => String.fromCodePoint(Number(n) % 0x110000)).replace(/&#x([0-9a-f]+);?/gi, (_m, n: string) => String.fromCodePoint(parseInt(n, 16) % 0x110000)).replace(/&colon;/gi, ":").replace(/&tab;/gi, "\t").replace(/&newline;/gi, "\n");
}

/** `https:`, `http:`, `mailto:`, `tel:` and in-page anchors; nothing else. */
function safeHref(value: string): string | null {
	const v = decodeEntities(value).replace(/[\u0000- \u007f]+/g, "");
	if (v.startsWith("#")) return value;
	return /^(https?:|mailto:|tel:)/i.test(v) ? value : null;
}

function attributes(tag: string, raw: string, opts: { remoteImages: boolean }): string {
	const out: string[] = [];
	const allowed = ATTRS[tag];
	for (const m of raw.matchAll(/([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
		const name = m[1]!.toLowerCase();
		const value = m[2] ?? m[3] ?? m[4] ?? "";
		if (!ATTRS["*"]!.has(name) && !allowed?.has(name)) continue;
		if (name === "href") {
			const href = safeHref(value);
			if (href) out.push(`href="${escapeAttr(href)}"`, 'rel="noopener noreferrer nofollow"', 'target="_blank"');
			continue;
		}
		if (name === "src") {
			const v = decodeEntities(value).trim();
			if (/^cid:/i.test(v) || /^data:image\/(png|gif|jpe?g|webp);base64,/i.test(v)) out.push(`src="${escapeAttr(value)}"`);
			else if (/^https?:/i.test(v)) out.push(opts.remoteImages ? `src="${escapeAttr(value)}"` : `data-remote-src="${escapeAttr(value)}"`);
			continue;
		}
		out.push(`${name}="${escapeAttr(value)}"`);
	}
	return out.length ? ` ${out.join(" ")}` : "";
}

export function sanitizeHtml(html: string, opts: { remoteImages?: boolean } = {}): string | null {
	const options = { remoteImages: opts.remoteImages ?? false };
	// Comments, CDATA, processing instructions and doctype go first.
	const src = html.replace(/<!--[\s\S]*?(-->|$)/g, "").replace(/<!\[CDATA\[[\s\S]*?(\]\]>|$)/g, "").replace(/<[!?][^>]*>/g, "");
	const out: string[] = [];
	const open: string[] = [];
	let dropping: string | null = null;
	let depth = 0;
	const re = /<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^>]*?)?)\s*(\/?)>/g;
	let last = 0;
	for (let m = re.exec(src); m; m = re.exec(src)) {
		const text = src.slice(last, m.index);
		last = re.lastIndex;
		if (!dropping && text) out.push(escapeText(text));
		const closing = m[0].startsWith("</");
		const tag = m[1]!.toLowerCase();
		if (dropping) {
			if (tag === dropping) depth += closing ? -1 : m[3] ? 0 : 1;
			if (depth <= 0) dropping = null;
			continue;
		}
		if (DROP_WITH_CONTENT.has(tag)) {
			if (!closing && !m[3]) {
				dropping = tag;
				depth = 1;
			}
			continue;
		}
		if (!ALLOWED.has(tag)) continue;
		if (closing) {
			const at = open.lastIndexOf(tag);
			if (at < 0) continue;
			while (open.length > at) out.push(`</${open.pop()}>`);
			continue;
		}
		out.push(`<${tag}${attributes(tag, m[2] ?? "", options)}>`);
		if (!VOID.has(tag) && !m[3]) open.push(tag);
	}
	if (!dropping) out.push(escapeText(src.slice(last)));
	while (open.length) out.push(`</${open.pop()}>`);
	const result = out.join("").trim();
	if (!result) return null;
	return new TextEncoder().encode(result).length > MAX_HTML ? null : result;
}
