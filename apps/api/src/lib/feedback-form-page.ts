import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { FeedbackKind, PublicFeedbackForm } from "@yard/shared/contract";
import { escapeHtml as esc } from "./email-layout.ts";
import { tokenVariables } from "./status/page.ts";

/**
 * A workspace's hosted feedback form as server-rendered HTML at `/feedback/<slug>`: it works without JavaScript and
 * posts back to its own address. The colours are the design tokens (`packages/shared/ui/tokens.css`) in light and dark.
 */

const PAGE_CSS = `
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font-family:"Atkinson Hyperlegible Next",system-ui,-apple-system,"Segoe UI",sans-serif;font-size:1rem;line-height:1.5rem}
a{color:var(--accent-text);text-underline-offset:2px}
a:focus-visible,button:focus-visible,input:focus-visible,textarea:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.wrap{max-width:560px;margin:0 auto;padding:40px 16px 64px}
h1{margin:0;font-size:1.5rem;line-height:2rem;font-weight:700;overflow-wrap:anywhere}
p{margin:0}
.muted{color:var(--text-muted)}
.small{font-size:.875rem;line-height:1.25rem}
.lead{margin-top:4px;overflow-wrap:anywhere}
form{display:flex;flex-direction:column;gap:20px;margin-top:28px}
.field{display:flex;flex-direction:column;gap:6px}
label,legend{font-weight:700}
label .muted,legend .muted{font-weight:400}
fieldset{margin:0;padding:0;border:0;min-width:0}
legend{padding:0;margin-bottom:6px}
.kinds{display:flex;flex-wrap:wrap;gap:8px}
.kinds label{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 14px;border:1px solid var(--line-strong);border-radius:6px;background:var(--surface);font-weight:400;cursor:pointer}
.kinds label:has(input:checked){border-color:var(--accent);background:var(--surface-hover)}
.kinds input{margin:0;accent-color:var(--accent)}
input[type=text],input[type=email],textarea{width:100%;min-width:0;padding:0 12px;border:1px solid var(--line-strong);border-radius:6px;background:var(--surface);color:var(--text);font:inherit}
input[type=text],input[type=email]{height:44px}
textarea{min-height:144px;padding:10px 12px;resize:vertical}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.trap{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
button{align-self:flex-start;height:44px;padding:0 18px;border:0;border-radius:6px;background:var(--accent);color:var(--accent-contrast);font:inherit;font-weight:700;cursor:pointer}
button:hover{background:var(--accent-hover)}
.notice{margin-top:24px;padding:12px 16px;border-radius:10px}
.tone-ok{background:var(--ok-bg);color:var(--ok-text)}
.tone-warn{background:var(--warn-bg);color:var(--warn-text)}
.tone-danger{background:var(--danger-bg);color:var(--danger-text)}
.more{margin-top:16px}
footer{margin-top:48px;font-size:.875rem;line-height:1.25rem;color:var(--text-muted)}
@media (max-width:480px){.pair{grid-template-columns:1fr}button{align-self:stretch}}
`;

let styles: { css: string; hash: string } | null = null;

function stylesheet(): { css: string; hash: string } {
	if (styles) return styles;
	let tokens = "";
	try {
		tokens = tokenVariables(readFileSync(Bun.resolveSync("@yard/shared/ui/tokens.css", import.meta.dir), "utf8"));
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
${body}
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
