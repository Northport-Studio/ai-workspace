import { createHash } from "node:crypto";

import type { FeedbackKind, PublicFeedbackForm } from "@yard/shared/contract";
import { escapeHtml as esc } from "@yard/shared";
import { pageTokens } from "./status/page.ts";

/**
 * A workspace's hosted feedback form as server-rendered HTML at `/feedback/<slug>`: it works without JavaScript and
 * posts back to its own address. It looks like Pane (a raised card on the page's ground, Pane's controls) and its
 * colours are Pane's tokens (`@yard/pane/tokens.css`, light and dark by the visitor's setting).
 */

const PAGE_CSS = `
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font-family:var(--font-ui,system-ui,sans-serif);font-size:var(--text-md,14px);line-height:var(--lh,1.45);-webkit-font-smoothing:antialiased}
a{color:var(--accent-text);text-decoration:none}
a:hover{text-decoration:underline;text-underline-offset:2px}
a:focus-visible,button:focus-visible,input:focus-visible,textarea:focus-visible{outline:none;box-shadow:var(--focus)}
.wrap{max-width:560px;margin:0 auto;padding:48px 16px 48px}
.card{background:var(--raised);border-radius:var(--r-3,10px);box-shadow:var(--shadow-1),0 0 0 1px var(--line);padding:24px}
h1{margin:0;font-size:var(--text-xl,20px);line-height:1.3;font-weight:600;letter-spacing:-.01em;overflow-wrap:anywhere}
p{margin:0}
.muted{color:var(--text-3)}
.lead{margin-top:6px;color:var(--text-2);overflow-wrap:anywhere}
form{display:flex;flex-direction:column;gap:16px;margin-top:20px;padding-top:20px;border-top:1px solid var(--line)}
.field{display:flex;flex-direction:column;gap:6px;min-width:0}
label,legend{font-size:var(--text-sm,13px);font-weight:500;color:var(--text-2)}
label .muted,legend .muted{font-weight:400;color:var(--text-3)}
fieldset{margin:0;padding:0;border:0;min-width:0}
legend{padding:0;margin-bottom:6px}
.kinds{display:inline-flex;flex-wrap:wrap;gap:2px;padding:2px;border-radius:var(--r-2,7px);background:var(--sunken)}
.kinds label{position:relative;display:inline-flex;align-items:center;min-height:32px;padding:0 14px;border-radius:calc(var(--r-2,7px) - 2px);color:var(--text-2);font-size:var(--text-md,14px);font-weight:500;cursor:pointer}
.kinds label:hover{color:var(--text)}
.kinds label:has(input:checked){background:var(--seg-on,var(--raised));color:var(--text);box-shadow:var(--shadow-1)}
.kinds label:has(input:focus-visible){box-shadow:var(--focus)}
.kinds input{position:absolute;inset:0;margin:0;opacity:0;cursor:pointer}
input[type=text],input[type=email],textarea{width:100%;min-width:0;padding:0 10px;border:0;border-radius:var(--r-2,7px);background:var(--panel);box-shadow:inset 0 0 0 1px var(--line-strong);color:var(--text);font:inherit}
input[type=text]:hover,input[type=email]:hover,textarea:hover{box-shadow:inset 0 0 0 1px var(--text-3)}
input[type=text],input[type=email]{height:36px}
textarea{min-height:128px;padding:8px 10px;resize:vertical}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.trap{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
button{align-self:flex-start;height:36px;padding:0 16px;border:0;border-radius:var(--r-2,7px);background:var(--accent);color:var(--on-accent);font:inherit;font-weight:500;cursor:pointer}
button:hover{background:var(--accent-hover)}
button:active{background:var(--accent-press)}
.notice{margin-top:16px;padding:10px 12px;border-radius:var(--r-2,7px)}
.tone-ok{background:var(--success-soft);color:var(--success-text)}
.tone-warn{background:var(--warning-soft);color:var(--warning-text)}
.tone-danger{background:var(--danger-soft);color:var(--danger-text)}
.more{margin-top:16px}
footer{margin-top:20px;text-align:center;font-size:var(--text-xs,12px);color:var(--text-3)}
@media (max-width:480px){.wrap{padding:16px 12px 32px}.card{padding:18px 16px}.pair{grid-template-columns:1fr}input[type=text],input[type=email],button,.kinds label{min-height:44px;height:auto}input[type=text],input[type=email]{height:44px}button{align-self:stretch;height:44px}.kinds{display:flex}.kinds label{flex:1;justify-content:center}}
`;

let styles: { css: string; hash: string } | null = null;

function stylesheet(): { css: string; hash: string } {
	if (styles) return styles;
	let tokens = "";
	try {
		tokens = pageTokens();
	} catch (err) {
		console.error(JSON.stringify({ tag: "feedback_tokens_unreadable", error: String(err) }));
	}
	const css = `${tokens}\n${PAGE_CSS}`;
	styles = { css, hash: createHash("sha256").update(css).digest("base64") };
	return styles;
}

/** The page's own policy: its one stylesheet, the form back to itself, nothing else. */
export function feedbackPageCsp(): string {
	return `default-src 'none'; style-src 'sha256-${stylesheet().hash}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`;
}

function shell(title: string, body: string): string {
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="robots" content="noindex">
<title>${esc(title)}</title>
<link rel="icon" href="data:,">
<style>${stylesheet().css}</style>
</head>
<body>
<div class="wrap">
<main class="card">
${body}
</main>
<footer>Powered by Yard</footer>
</div>
</body>
</html>`;
}

export type FeedbackNotice = { tone: "ok" | "warn" | "danger"; text: string } | null;
/** What the visitor typed, shown again when the form comes back with a problem. */
export interface FeedbackDraft {
	kind?: FeedbackKind;
	title?: string;
	body?: string;
	name?: string;
	email?: string;
}

/** As the in-app dialog (`FeedbackDialog.svelte`): general feedback first, and the form opens on it. */
const KINDS: { value: FeedbackKind; label: string }[] = [
	{ value: "other", label: "Feedback" },
	{ value: "feature", label: "Idea" },
	{ value: "bug", label: "Problem" },
];

export function renderFeedbackForm(form: PublicFeedbackForm, notice: FeedbackNotice = null, draft: FeedbackDraft = {}): string {
	const path = `/feedback/${encodeURIComponent(form.slug)}`;
	const kind = draft.kind ?? "other";
	const optional = ' <span class="muted">(optional)</span>';
	const email =
		form.email === "off"
			? ""
			: `<div class="field"><label for="email">Email${form.email === "optional" ? optional : ""}</label><input id="email" name="email" type="email" maxlength="254" autocomplete="email" value="${esc(draft.email ?? "")}"${form.email === "required" ? " required" : ""}></div>`;
	const body = `<h1>${esc(form.title)}</h1>
${form.description ? `<p class="muted lead">${esc(form.description)}</p>` : ""}
${notice ? `<p class="notice tone-${notice.tone}" role="${notice.tone === "ok" ? "status" : "alert"}">${esc(notice.text)}</p>` : ""}
<form method="post" action="${path}">
<fieldset><legend>What is it about?</legend><div class="kinds">${KINDS.map((k) => `<label><input type="radio" name="kind" value="${k.value}"${k.value === kind ? " checked" : ""}>${k.label}</label>`).join("")}</div></fieldset>
<div class="field"><label for="title">Title${optional}</label><input id="title" name="title" type="text" maxlength="140" value="${esc(draft.title ?? "")}"></div>
<div class="field"><label for="body">Details</label><textarea id="body" name="body" maxlength="5000">${esc(draft.body ?? "")}</textarea></div>
<div class="${form.email === "off" ? "field" : "pair"}"><div class="field"><label for="name">Your name${optional}</label><input id="name" name="name" type="text" maxlength="120" autocomplete="name" value="${esc(draft.name ?? "")}"></div>${email}</div>
<div class="trap" aria-hidden="true"><label for="website">Leave this empty</label><input id="website" name="website" type="text" tabindex="-1" autocomplete="off"></div>
<button type="submit">Send feedback</button>
</form>`;
	return shell(form.title, body);
}

/** The answer after a send, and the not-found and too-many-requests pages. */
export function renderFeedbackMessage(input: { title: string; heading: string; text: string; tone: "ok" | "warn"; link?: { href: string; label: string } }): string {
	const body = `<h1>${esc(input.heading)}</h1>
<p class="notice tone-${input.tone}" role="status">${esc(input.text)}</p>
${input.link ? `<p class="more"><a href="${esc(input.link.href)}">${esc(input.link.label)}</a></p>` : ""}`;
	return shell(input.title, body);
}
