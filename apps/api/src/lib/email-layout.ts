/**
 * The one layout every email uses: the Yard mark and wordmark, a white card on the design's light paper, and a
 * footer that says why the person got it. Built from tables and inline styles, since mail clients drop `<style>`
 * and flexbox; the colours are the `.paper-light` tokens of `packages/shared/ui/tokens.css`, kept light in every
 * client. The plain-text part is made from the same content, so a text-only client misses nothing.
 */

/** `.paper-light` and accent tokens (packages/shared/ui/tokens.css). */
const C = {
	paper: "#fbfaf8",
	card: "#ffffff",
	line: "#ebe8e3",
	ink: "#1b1a20",
	ink2: "#3a3842",
	muted: "#6a6774",
	fill: "#ece9e4",
	accent: "#7c5cf0",
} as const;

const SANS = `Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`;
const MONO = `'Geist Mono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace`;

export interface EmailLink {
	label: string;
	url: string;
}

export interface EmailContent {
	/** The instance's web origin (`PUBLIC_WEB_URL`): the logo is served from it. */
	baseUrl: string;
	/** The line inbox lists show after the subject. */
	preheader: string;
	heading: string;
	paragraphs: string[];
	/** A code to type in, shown large in mono. */
	code?: string;
	/** The one button. Its URL is also printed in full below it, for clients that block buttons. */
	action?: EmailLink;
	/** After the content, in small type: how long a code or link lasts, what to do if it was not you. */
	note?: string;
	footer: {
		/** Why the person got this email. */
		reason: string;
		/** Footer links, e.g. "Manage email preferences" and "Unsubscribe from these emails". */
		links?: EmailLink[];
	};
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (ch) => ESCAPES[ch]!);

/** Paragraph text keeps its line breaks. */
const para = (value: string) => escapeHtml(value).replace(/\r?\n/g, "<br>");

export function renderEmail(content: EmailContent): { html: string; text: string } {
	return { html: html(content), text: text(content) };
}

function html(m: EmailContent): string {
	const base = m.baseUrl.replace(/\/+$/, "");
	const p = (inner: string, style = "") => `<p style="margin:0 0 14px;font-size:14px;line-height:1.55;color:${C.ink2};${style}">${inner}</p>`;
	const body = [
		`<h1 style="margin:0 0 14px;font-size:20px;line-height:1.3;font-weight:600;letter-spacing:-0.01em;color:${C.ink};">${escapeHtml(m.heading)}</h1>`,
		...m.paragraphs.map((x) => p(para(x))),
		m.code
			? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 18px;"><tr><td style="background:${C.paper};border:1px solid ${C.line};border-radius:10px;padding:14px 22px;font-family:${MONO};font-size:30px;line-height:1;font-weight:600;letter-spacing:0.18em;color:${C.ink};">${escapeHtml(m.code)}</td></tr></table>`
			: "",
		m.action
			? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 16px;"><tr><td style="border-radius:8px;background:${C.accent};"><a href="${escapeHtml(m.action.url)}" style="display:inline-block;padding:11px 20px;font-family:${SANS};font-size:14px;font-weight:600;line-height:1;color:#ffffff;text-decoration:none;border-radius:8px;">${escapeHtml(m.action.label)}</a></td></tr></table>` +
				p(`Or open this link: <a href="${escapeHtml(m.action.url)}" style="color:${C.accent};text-decoration:underline;word-break:break-all;">${escapeHtml(m.action.url)}</a>`, `font-size:12.5px;color:${C.muted};`)
			: "",
		m.note ? p(para(m.note), `font-size:12.5px;color:${C.muted};margin:0;`) : "",
	].join("");
	const links = (m.footer.links ?? []).map((l) => `<a href="${escapeHtml(l.url)}" style="color:${C.muted};text-decoration:underline;">${escapeHtml(l.label)}</a>`).join(` &nbsp;·&nbsp; `);
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(m.heading)}</title>
</head>
<body style="margin:0;padding:0;background:${C.paper};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(m.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.paper};">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;font-family:${SANS};">
<tr><td style="padding:0 4px 18px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td style="vertical-align:middle;"><img src="${escapeHtml(base)}/email-logo.png" width="28" height="28" alt="Yard" style="display:block;width:28px;height:28px;border:0;"></td>
<td style="vertical-align:middle;padding-left:9px;font-family:${SANS};font-size:18px;font-weight:600;letter-spacing:-0.02em;color:${C.ink};">Yard</td>
</tr></table>
</td></tr>
<tr><td style="background:${C.card};border:1px solid ${C.line};border-radius:12px;padding:28px 28px 24px;">${body}</td></tr>
<tr><td style="padding:18px 4px 0;font-family:${SANS};font-size:12px;line-height:1.55;color:${C.muted};">
<p style="margin:0 0 6px;">${para(m.footer.reason)}</p>
${links ? `<p style="margin:0;">${links}</p>` : ""}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

function text(m: EmailContent): string {
	const parts = [m.heading, ...m.paragraphs];
	if (m.code) parts.push(m.code);
	if (m.action) parts.push(`${m.action.label}: ${m.action.url}`);
	if (m.note) parts.push(m.note);
	const footer = [m.footer.reason, ...(m.footer.links ?? []).map((l) => `${l.label}: ${l.url}`)];
	return `${parts.join("\n\n")}\n\n--\n${footer.join("\n")}\n`;
}
