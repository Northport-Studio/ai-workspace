import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import type { PublicIncident, PublicIncidentDetail, PublicMaintenance, PublicStatusHistory, PublicStatusPage } from "@yard/shared/contract";
import {
	affectedLabel,
	COMPONENT_STATE,
	dayBars,
	formatDateTime,
	formatDuration,
	formatUptime,
	IMPACT,
	INCIDENT_STATUS,
	overallView,
	problemDays,
	TONE_ICON,
	type Tone,
	type View,
} from "@yard/shared/status";
import { INLINE_ICONS } from "@yard/shared/ui/icons.ts";
import { escapeHtml as esc } from "@yard/shared";

/**
 * The public status page as server-rendered HTML, readable without JavaScript: `/status/<slug>`, its history, an
 * incident, and the subscription confirm and unsubscribe answers. The colours are the design tokens
 * (`packages/shared/ui/tokens.css`, read once at startup) in light and dark; the words, tones and formats come from
 * the shared view model (`@yard/shared/status`) that the web app's Svelte pages use too.
 */

/** tokens.css without its imports and Tailwind's `@theme` and `@utility` blocks: Yard's variables for both themes. */
export function tokenVariables(raw: string): string {
	let css = raw.replace(/^@import[^\n]*\n/gm, "");
	for (let start = css.search(/@(theme|utility)\b/); start !== -1; start = css.search(/@(theme|utility)\b/)) {
		let depth = 0;
		let i = css.indexOf("{", start);
		for (; i < css.length; i++) {
			if (css[i] === "{") depth++;
			else if (css[i] === "}" && --depth === 0) break;
		}
		css = css.slice(0, start) + css.slice(i + 1);
	}
	return css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\n\s*\n+/g, "\n");
}

/**
 * The variables a page the API serves draws with: Pane's tokens (light, dark and the system theme), which
 * tokens.css pulls in by `@import` and `tokenVariables` drops, then Yard's aliases onto them. Throws when a file is
 * missing; the caller logs it and serves the page unstyled.
 */
export function pageTokens(): string {
	const yard = Bun.resolveSync("@yard/shared/ui/tokens.css", import.meta.dir);
	const pane = (name: string) => readFileSync(Bun.resolveSync(`@yard/pane/${name}`, dirname(yard)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
	return `${pane("tokens.css")}\n${pane("tokens-auto.css")}\n${tokenVariables(readFileSync(yard, "utf8"))}`;
}


const PAGE_CSS = `
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font-family:"Atkinson Hyperlegible Next",system-ui,-apple-system,"Segoe UI",sans-serif;font-size:1rem;line-height:1.5rem}
a{color:var(--accent-text);text-underline-offset:2px}
a:focus-visible,button:focus-visible,input:focus-visible{outline:none;box-shadow:var(--focus)}
.wrap{max-width:760px;margin:0 auto;padding:40px 16px 64px}
.top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px 16px;margin-bottom:24px}
.top>div{min-width:0;flex:1 1 280px;display:flex;flex-direction:column;gap:4px}
h1{margin:0;font-size:1.5rem;line-height:2rem;font-weight:700;overflow-wrap:anywhere}
h2{margin:0 0 12px;font-size:1.25rem;line-height:1.75rem;font-weight:700}
h3{margin:0;font-size:1rem;line-height:1.5rem;font-weight:700;overflow-wrap:anywhere}
p{margin:0}
.muted{color:var(--text-muted)}
.small{font-size:.875rem;line-height:1.25rem}
.btn{display:inline-flex;align-items:center;height:40px;padding:0 14px;border:1px solid var(--line-strong);border-radius:6px;background:var(--surface);color:var(--text);font-weight:500;text-decoration:none;white-space:nowrap}
.btn:hover{background:var(--surface-hover)}
section{margin-top:32px}
.panel{background:var(--surface);border:1px solid var(--line);border-radius:10px}
.stack>*+*{margin-top:16px}
.banner{display:flex;flex-direction:column;gap:4px;padding:16px 20px;border-radius:10px}
.banner strong{display:flex;align-items:center;gap:10px;font-size:1.25rem;line-height:1.75rem}
.banner svg{flex:none}
.tone-ok{background:var(--ok-bg);color:var(--ok-text)}
.tone-warn{background:var(--warn-bg);color:var(--warn-text)}
.tone-danger{background:var(--danger-bg);color:var(--danger-text)}
.tone-info{background:var(--info-bg);color:var(--info-text)}
.tone-neutral{background:var(--surface-hover);color:var(--text-muted)}
.chip{display:inline-flex;flex:none;align-items:center;gap:6px;height:24px;padding:0 8px;border-radius:6px;font-size:.875rem;line-height:1.25rem;font-weight:500;white-space:nowrap}
.chip.plain{height:auto;padding:0;background:none}
.chip.plain.tone-neutral{color:var(--text-muted)}
.list{list-style:none;margin:0;padding:0}
.list>li{padding:16px 20px;border-top:1px solid var(--line)}
.list>li:first-child{border-top:0}
.row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 12px}
.row>.grow{min-width:0;flex:1 1 200px}
.bars{display:flex;gap:2px;height:28px;margin-top:12px}
.bar{flex:1 1 0;min-width:0}
.bar.ok{background:var(--ok)}
.bar.warn{background:var(--warn)}
.bar.danger{background:var(--danger)}
.bar.info{background:var(--info)}
.bar.neutral{background:var(--gray-5)}
.scale{display:flex;justify-content:space-between;gap:8px;margin-top:6px;font-size:.875rem;line-height:1.25rem;color:var(--text-muted)}
.scale>span:nth-child(2){text-align:center}
.scale>span:first-child,.scale>span:last-child{white-space:nowrap}
.d30{display:none}
.incident{padding:16px 20px}
.incident+.incident{border-top:1px solid var(--line)}
.meta{display:flex;flex-wrap:wrap;gap:4px 12px;margin-top:4px;font-size:.875rem;line-height:1.25rem;color:var(--text-muted)}
.updates{list-style:none;margin:8px 0 0;padding:0}
.updates li{display:grid;grid-template-columns:176px minmax(0,1fr);gap:4px 16px;padding:12px 0;border-top:1px solid var(--line)}
.updates li:first-child{border-top:0}
.updates .when{display:flex;flex-direction:column;font-size:.875rem;line-height:1.25rem;color:var(--text-muted)}
.body p+p{margin-top:8px}
.body{overflow-wrap:anywhere}
.legend{display:flex;flex-wrap:wrap;gap:4px 16px;margin-top:12px;font-size:.875rem;line-height:1.25rem;color:var(--text-muted)}
.legend span{display:inline-flex;align-items:center;gap:6px}
.swatch{width:10px;height:10px;display:inline-block}
.swatch.ok{background:var(--ok)}.swatch.warn{background:var(--warn)}.swatch.danger{background:var(--danger)}.swatch.neutral{background:var(--gray-5)}
form.subscribe{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
label.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
input[type=email]{flex:1 1 220px;min-width:0;height:44px;padding:0 12px;border:1px solid var(--line-strong);border-radius:6px;background:var(--bg);color:var(--text);font:inherit}
button{height:44px;padding:0 16px;border:0;border-radius:6px;background:var(--accent);color:var(--accent-contrast);font:inherit;font-weight:700;cursor:pointer}
button:hover{background:var(--accent-hover)}
.more{margin-top:12px}
.notice{margin-top:12px;padding:12px 16px;border-radius:10px}
.pm h3{margin-top:16px}
.pm h3:first-child{margin-top:0}
.pm ul{margin:8px 0 0;padding-left:20px}
footer{margin-top:48px;display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px 16px;font-size:.875rem;line-height:1.25rem;color:var(--text-muted)}
footer nav{display:flex;flex-wrap:wrap;gap:4px 16px}
@media (max-width:600px){.bars .bar:nth-child(-n+60){display:none}.d90{display:none}.d30{display:inline}.banner strong{font-size:1rem;line-height:1.5rem}.updates li{grid-template-columns:1fr}.updates .when{flex-direction:row;gap:8px}.probs{display:none}}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
`;

let styles: { css: string; hash: string } | null = null;

/** Read once: the token variables and the page's own rules, with the CSP hash that allows exactly this stylesheet. */
function stylesheet(): { css: string; hash: string } {
	if (styles) return styles;
	let tokens = "";
	try {
		tokens = pageTokens();
	} catch (err) {
		console.error(JSON.stringify({ tag: "status_tokens_unreadable", error: String(err) }));
	}
	const css = `${tokens}\n${PAGE_CSS}`;
	styles = { css, hash: createHash("sha256").update(css).digest("base64") };
	return styles;
}

/** The page's own policy: its one stylesheet, forms back to itself, nothing else. */
export function pageCsp(): string {
	return `default-src 'none'; style-src 'sha256-${stylesheet().hash}'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`;
}

const icon = (name: string, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${INLINE_ICONS[name as keyof typeof INLINE_ICONS] ?? ""}</svg>`;
/** A status word with its icon and tone: a filled chip, or `plain` on the row's background. */
const chip = (v: View, plain = false) => `<span class="chip${plain ? " plain" : ""} tone-${v.tone}">${icon(TONE_ICON[v.tone], 14)}${esc(v.label)}</span>`;
const paragraphs = (text: string) => `<div class="body">${text
	.split(/\n{2,}/)
	.map((p) => `<p>${esc(p).replace(/\r?\n/g, "<br>")}</p>`)
	.join("")}</div>`;
const time = (isoTime: string) => `<time datetime="${esc(isoTime)}">${esc(formatDateTime(isoTime))}</time>`;
const pagePath = (slug: string) => `/status/${encodeURIComponent(slug)}`;

interface Shell {
	title: string;
	description?: string;
	slug?: string;
	body: string;
}

function shell(s: Shell): string {
	const { css } = stylesheet();
	const links = s.slug
		? `<nav aria-label="More from this page"><a href="${pagePath(s.slug)}">Current status</a><a href="${pagePath(s.slug)}/history">Incident history</a><a href="/v1/status/${encodeURIComponent(s.slug)}/feed.atom">Atom feed</a><a href="/v1/status/${encodeURIComponent(s.slug)}/summary.json">summary.json</a></nav>`
		: "<span></span>";
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(s.title)}</title>
<link rel="icon" href="data:,">
${s.description ? `<meta name="description" content="${esc(s.description)}">` : ""}
${s.slug ? `<link rel="alternate" type="application/atom+xml" title="${esc(s.title)}" href="/v1/status/${encodeURIComponent(s.slug)}/feed.atom">` : ""}
<style>${css}</style>
</head>
<body>
<div class="wrap">
${s.body}
<footer>${links}<span>Powered by Yard</span></footer>
</div>
</body>
</html>`;
}

/** The title row: the page's name (or a link back to it), and "Subscribe to updates" when it takes subscribers. */
function header(page: { slug: string; title: string; description: string | null; subscriptionsEnabled: boolean }, heading?: string): string {
	const title = heading ? `<p class="small"><a href="${pagePath(page.slug)}">${esc(page.title)}</a></p><h1>${esc(heading)}</h1>` : `<h1>${esc(page.title)}</h1>${page.description ? `<p class="muted">${esc(page.description)}</p>` : ""}`;
	return `<header class="top"><div>${title}</div>${page.subscriptionsEnabled ? `<a class="btn" href="${pagePath(page.slug)}#subscribe">Subscribe to updates</a>` : ""}</header>`;
}

function incidentBlock(incident: PublicIncident, components: { id: string; name: string }[], slug: string, opts: { link: boolean; allUpdates: boolean }): string {
	const updates = opts.allUpdates ? incident.updates : incident.updates.slice(0, 1);
	const title = opts.link ? `<a href="${pagePath(slug)}/incidents/${encodeURIComponent(incident.id)}">${esc(incident.title)}</a>` : esc(incident.title);
	return `<article class="incident">
<div class="row"><h3 class="grow">${title}</h3>${chip(INCIDENT_STATUS[incident.status])}</div>
<div class="meta"><span>${esc(IMPACT[incident.impact].label)}</span><span>Affects ${esc(affectedLabel(incident.componentIds, components))}</span><span>Started ${time(incident.startedAt)}</span>${incident.resolvedAt ? `<span>Lasted ${esc(formatDuration(incident.startedAt, incident.resolvedAt))}</span>` : ""}</div>
<ol class="updates">${updates.map((u) => `<li><div class="when"><span>${esc(INCIDENT_STATUS[u.status].label)}</span>${time(u.createdAt)}</div>${paragraphs(u.body)}</li>`).join("")}</ol>
</article>`;
}

function maintenanceBlock(m: PublicMaintenance, components: { id: string; name: string }[]): string {
	const view: View = m.active ? { label: "In progress", tone: "info" } : new Date(m.endsAt) <= new Date() ? { label: "Completed", tone: "ok" } : { label: "Scheduled", tone: "neutral" };
	return `<article class="incident">
<div class="row"><h3 class="grow">${esc(m.title)}</h3>${chip(view)}</div>
<div class="meta"><span>Affects ${esc(affectedLabel(m.componentIds, components))}</span><span>${time(m.startsAt)} to ${time(m.endsAt)}</span></div>
${m.body ? `<div class="more">${paragraphs(m.body)}</div>` : ""}
</article>`;
}

const daysWith = (n: number) => (n ? `, ${n} ${n === 1 ? "day" : "days"} with problems` : "");

export type SubscribeNotice = { tone: Tone; text: string } | null;

export function renderStatusPage(data: PublicStatusPage, notice: SubscribeNotice = null): string {
	const overall = overallView(data.components);
	const slug = data.page.slug;
	const comps = data.components;
	const components = comps.length
		? `<ul class="list panel">${comps
				.map((c) => {
					const bad = problemDays(c.days);
					return `<li>
<div class="row"><div class="grow"><h3>${esc(c.name)}</h3>${c.description ? `<p class="small muted">${esc(c.description)}</p>` : ""}</div>${chip(COMPONENT_STATE[c.state], true)}</div>
<div class="bars" role="img" aria-label="${esc(`${c.name}, last 90 days: ${bad === 0 ? "no days with problems" : `${bad} ${bad === 1 ? "day" : "days"} with problems`}`)}">${dayBars(c.days)
						.map((b) => `<span class="bar ${b.tone}" title="${esc(b.title)}"></span>`)
						.join("")}</div>
<div class="scale"><span><span class="d90">90 days ago</span><span class="d30">30 days ago</span></span><span><span class="d90">${esc(formatUptime(c.uptime90d))} up<span class="probs">${daysWith(bad)}</span></span><span class="d30">${esc(formatUptime(c.uptime30d))} up<span class="probs">${daysWith(problemDays(c.days.slice(-30)))}</span></span></span><span>Today</span></div>
</li>`;
				})
				.join("")}</ul>
<div class="legend" aria-hidden="true"><span><i class="swatch ok"></i>No problems</span><span><i class="swatch warn"></i>Some checks failed</span><span><i class="swatch danger"></i>Down</span><span><i class="swatch neutral"></i>No data</span></div>`
		: `<p class="panel incident muted">No components yet.</p>`;
	const active = data.maintenance.filter((m) => m.active);
	const upcoming = data.maintenance.filter((m) => !m.active);
	const body = `${header(data.page)}
<div class="banner tone-${overall.tone}" role="status"><strong>${icon(TONE_ICON[overall.tone], 22)}${esc(overall.label)}</strong><span class="small">Updated ${time(data.updatedAt)}</span></div>
${data.incidents.length ? `<section aria-labelledby="h-open"><h2 id="h-open">Open incidents</h2><div class="panel">${data.incidents.map((i) => incidentBlock(i, comps, slug, { link: true, allUpdates: true })).join("")}</div></section>` : ""}
${active.length ? `<section aria-labelledby="h-maint"><h2 id="h-maint">Maintenance in progress</h2><div class="panel">${active.map((m) => maintenanceBlock(m, comps)).join("")}</div></section>` : ""}
<section aria-labelledby="h-comp"><h2 id="h-comp">Components</h2>${components}</section>
${upcoming.length ? `<section aria-labelledby="h-up"><h2 id="h-up">Scheduled maintenance</h2><div class="panel">${upcoming.map((m) => maintenanceBlock(m, comps)).join("")}</div></section>` : ""}
<section aria-labelledby="h-recent"><h2 id="h-recent">Past 7 days</h2>${data.recent.length ? `<div class="panel">${data.recent.map((i) => incidentBlock(i, comps, slug, { link: true, allUpdates: false })).join("")}</div>` : `<p class="muted">No incidents in the past 7 days.</p>`}<p class="small more"><a href="${pagePath(slug)}/history">All incidents</a></p></section>
${
	data.page.subscriptionsEnabled
		? `<section id="subscribe" aria-labelledby="h-sub"><h2 id="h-sub">Get updates by email</h2><p class="muted">We email you when an incident is posted or updated and when maintenance starts and ends. You confirm your address first, and every email has an unsubscribe link.</p>
<form class="subscribe" method="post" action="${pagePath(slug)}/subscribe"><label class="sr" for="email">Email address</label><input id="email" name="email" type="email" required maxlength="254" autocomplete="email" placeholder="you@example.com"><button type="submit">Subscribe</button></form>
${notice ? `<p class="notice tone-${notice.tone}" role="status">${esc(notice.text)}</p>` : ""}</section>`
		: ""
}`;
	return shell({ title: `${data.page.title} status`, description: `${data.page.title}: ${overall.label}`, slug, body });
}

export function renderHistoryPage(data: PublicStatusHistory): string {
	const slug = data.page.slug;
	const body = `${header(data.page, "Incident history")}
<section aria-labelledby="h-inc"><h2 id="h-inc">Incidents</h2>${data.incidents.length ? `<div class="panel">${data.incidents.map((i) => incidentBlock(i, data.components, slug, { link: true, allUpdates: false })).join("")}</div>` : `<p class="muted">No incidents have been posted.</p>`}</section>
<section aria-labelledby="h-m"><h2 id="h-m">Past maintenance</h2>${data.maintenance.length ? `<div class="panel">${data.maintenance.map((m) => maintenanceBlock(m, data.components)).join("")}</div>` : `<p class="muted">None.</p>`}</section>`;
	return shell({ title: `${data.page.title} incident history`, slug, body });
}

export function renderIncidentPage(data: PublicIncidentDetail): string {
	const i = data.incident;
	const pm = i.postmortem;
	const pmSection = (heading: string, text: string | null) => (text ? `<h3>${esc(heading)}</h3>${paragraphs(text)}` : "");
	const body = `${header(data.page, i.title)}
<div class="panel">${incidentBlock(i, data.components, data.page.slug, { link: false, allUpdates: true })}</div>
${
	pm
		? `<section class="pm" aria-labelledby="h-pm"><h2 id="h-pm">Postmortem</h2><div class="panel incident">${pmSection("Summary", pm.summary)}${pmSection("Impact", pm.impact)}${pmSection("Root cause", pm.rootCause)}${pmSection("Contributing factors", pm.contributingFactors)}${pmSection("Resolution", pm.resolution)}${pmSection("Lessons learned", pm.lessons)}${pm.actionItems.length ? `<h3>Action items</h3><ul>${pm.actionItems.map((a) => `<li>${esc(a.title)} <span class="muted">(${a.done ? "done" : "open"})</span></li>`).join("")}</ul>` : ""}</div></section>`
		: ""
}`;
	return shell({ title: `${i.title}: ${data.page.title} status`, slug: data.page.slug, body });
}

/** Confirm, unsubscribe and not-found answers. */
export function renderMessagePage(input: { title: string; heading: string; text: string; tone: Tone; link?: { href: string; label: string } }): string {
	const body = `<header class="top"><div><h1>${esc(input.heading)}</h1></div></header>
<div class="banner tone-${input.tone}" role="status"><strong>${icon(TONE_ICON[input.tone], 22)}${esc(input.text)}</strong></div>
${input.link ? `<p class="small more"><a href="${esc(input.link.href)}">${esc(input.link.label)}</a></p>` : ""}`;
	return shell({ title: input.title, body });
}
