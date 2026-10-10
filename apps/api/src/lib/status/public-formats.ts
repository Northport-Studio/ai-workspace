import type { PublicIncident, PublicStatusPage, StatusSummary } from "@yard/shared/contract";
import { COMPONENT_STATE, type ComponentState, INCIDENT_STATUS, overallView, statusIncidentUrl } from "@yard/shared/status";

/**
 * Machine-readable renderings of a public page (ported from Internalize's public-formats.ts): `summary.json`, an
 * Atom feed and an SVG badge. Pure: every timestamp comes in from the caller. They are built from the public answer
 * only, so they cannot say more than the page does.
 */

/** A small, safe-to-poll answer: no ids, nothing about monitors. */
export function buildSummary(page: PublicStatusPage, apiUrl: string): StatusSummary {
	const next = page.maintenance.filter((m) => !m.active).sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
	return {
		page: { title: page.page.title, url: page.page.url },
		status: page.state,
		description: overallView(page.components).label,
		updatedAt: page.updatedAt,
		components: page.components.map((c) => ({ name: c.name, state: c.state, uptime30d: c.uptime30d, uptime90d: c.uptime90d })),
		activeIncidents: page.incidents.map((i) => ({ title: i.title, status: i.status, impact: i.impact, startedAt: i.startedAt, url: statusIncidentUrl(apiUrl, page.page.slug, i.id) })),
		nextMaintenance: next ? { title: next.title, startsAt: next.startsAt, endsAt: next.endsAt } : null,
	};
}

export function escapeXml(value: string): string {
	return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

/** Published incidents, newest first. Callers pass public incidents only (drafts never get here). */
export function buildAtomFeed(page: { title: string; slug: string; url: string }, incidents: PublicIncident[], opts: { apiUrl: string; generatedAt: string }): string {
	const feedUrl = `${page.url}/feed.atom`;
	const entries = incidents
		.map((incident) => {
			const url = statusIncidentUrl(opts.apiUrl, page.slug, incident.id);
			// Updates are newest first; the entry reads in order.
			const content = [...incident.updates]
				.reverse()
				.map((u) => `${INCIDENT_STATUS[u.status].label}: ${u.body}`)
				.join("\n\n");
			const updated = incident.updates[0]?.createdAt ?? incident.startedAt;
			return `  <entry>
    <id>urn:yard:status:${escapeXml(page.slug)}:incident:${escapeXml(incident.id)}</id>
    <title>${escapeXml(`${incident.title} (${INCIDENT_STATUS[incident.status].label})`)}</title>
    <link rel="alternate" href="${escapeXml(url)}"/>
    <updated>${new Date(updated).toISOString()}</updated>
    <published>${new Date(incident.startedAt).toISOString()}</published>
    <content type="text">${escapeXml(content)}</content>
  </entry>`;
		})
		.join("\n");
	const updated = incidents[0]?.updates[0]?.createdAt ?? opts.generatedAt;
	return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <id>urn:yard:status:${escapeXml(page.slug)}</id>
  <title>${escapeXml(`${page.title} status`)}</title>
  <link rel="self" href="${escapeXml(feedUrl)}"/>
  <link rel="alternate" href="${escapeXml(page.url)}"/>
  <updated>${new Date(updated).toISOString()}</updated>
  <author><name>${escapeXml(page.title)}</name></author>
${entries}
</feed>
`;
}

/** Dark enough for white text at 4.5:1 (the `-text` status tokens of the light theme). */
const BADGE_COLORS: Record<ComponentState, string> = {
	operational: "#156a2e",
	degraded: "#634d00",
	down: "#9c1033",
	maintenance: "#1a52a6",
	unknown: "#595956",
};

/** A flat badge: "status" and the state's word. No external fonts or images. */
export function buildBadgeSvg(state: ComponentState, label = "status"): string {
	const value = COMPONENT_STATE[state].label.toLowerCase();
	const width = (text: string) => Math.round(text.length * 6.6 + 12);
	const lw = width(label);
	const vw = width(value);
	const total = lw + vw;
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="20" role="img" aria-label="${escapeXml(`${label}: ${value}`)}">
  <title>${escapeXml(`${label}: ${value}`)}</title>
  <clipPath id="r"><rect width="${total}" height="20" rx="3"/></clipPath>
  <g clip-path="url(#r)">
    <rect width="${lw}" height="20" fill="#1a1a19"/>
    <rect x="${lw}" width="${vw}" height="20" fill="${BADGE_COLORS[state]}"/>
  </g>
  <g fill="#ffffff" text-anchor="middle" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11">
    <text x="${lw / 2}" y="14">${escapeXml(label)}</text>
    <text x="${lw + vw / 2}" y="14">${escapeXml(value)}</text>
  </g>
</svg>
`;
}
