<!--
	The public status page (w8, docs/public/features/status-pages.md), in Pane: a header with the page's mark and
	title, the overall state as an alert (what is wrong, said by component name), open incidents and maintenance,
	the components with their 90 days of uptime bars (30 on a narrow screen), the incident history of the past
	7 days, and the subscribe form. Readable from 390 px up, in the light and dark themes. Stateless: the public route
	passes the page's public answer and the subscribe form's fields.
-->
<script lang="ts">
	import type { PublicIncident, PublicMaintenance, PublicStatusPage } from "@yard/shared/contract";
	import { affectedLabel, COMPONENT_STATE, dayBars, formatDateTime, formatDuration, formatUptime, IMPACT, INCIDENT_STATUS, OVERALL, overallView, TONE_ICON } from "@yard/shared/status";
	import { Badge, Button, Icon, TextField } from "@yard/shared/ui";
	import { badgeTone, toneColor } from "./look.ts";

	interface Props {
		data: PublicStatusPage;
		/** Where the page's other parts live. */
		historyHref: string;
		feedHref: string;
		incidentHref: (id: string) => string;
		/** The subscribe form (shown when the page takes subscriptions). */
		email?: string;
		subscribing?: boolean;
		subscribed?: string | null;
		subscribeError?: string | null;
		onemail?: (email: string) => void;
		onsubscribe?: () => void;
	}

	let p: Props = $props();

	const ALERT: Record<string, string> = { ok: "success", warn: "warning", danger: "danger", info: "info", neutral: "info" };
	const BAR: Record<string, string> = { operational: "", degraded: "w", down: "d", maintenance: "w", nodata: "n" };

	const overall = $derived(p.data.components.length ? overallView(p.data.components) : OVERALL[p.data.state]);
	const mark = $derived(
		p.data.page.title
			.split(/\s+/)
			.filter(Boolean)
			.slice(0, 2)
			.map((w) => w[0]!.toUpperCase())
			.join("") || "S",
	);
	const active = $derived(p.data.maintenance.filter((m) => m.active));
	const upcoming = $derived(p.data.maintenance.filter((m) => !m.active));
	const latest = (i: PublicIncident) => i.updates[0] ?? null;
	const affects = (ids: string[]) => affectedLabel(ids, p.data.components);
</script>

{#snippet incidentRow(incident: PublicIncident, open: boolean)}
	{@const look = INCIDENT_STATUS[incident.status]}
	{@const last = latest(incident)}
	<a class="p-row incident" href={p.incidentHref(incident.id)} data-status-incident={incident.id}>
		<span class="p-dot-c" style:--c={toneColor(look.tone)}></span>
		<span class="p-vstack text">
			<span class="p-hstack line">
				<span class="p-h4 p-ell">{incident.title}</span>
				<Badge tone={badgeTone(look.tone)}>{look.label}</Badge>
				{#if open && incident.impact !== "none"}<Badge tone={badgeTone(IMPACT[incident.impact].tone)}>{IMPACT[incident.impact].label}</Badge>{/if}
			</span>
			{#if last}<span class="body">{last.body}</span>{/if}
			<span class="p-c3 small">
				{affects(incident.componentIds)} · {formatDateTime(incident.startedAt)}{#if incident.resolvedAt} · lasted {formatDuration(incident.startedAt, incident.resolvedAt).toLowerCase()}{/if}
			</span>
		</span>
		<Icon name="chevron-right" class="p-i p-c3" />
	</a>
{/snippet}

{#snippet maintenanceRow(m: PublicMaintenance)}
	<div class="p-row incident" data-status-maintenance={m.id}>
		<span class="p-dot-c" style:--c="var(--info)"></span>
		<span class="p-vstack text">
			<span class="p-hstack line"><span class="p-h4 p-ell">{m.title}</span><Badge tone="info">{m.active ? "In progress" : "Scheduled"}</Badge></span>
			{#if m.body}<span class="body">{m.body}</span>{/if}
			<span class="p-c3 small">{affects(m.componentIds)} · {formatDateTime(m.startsAt)} to {formatDateTime(m.endsAt)}</span>
		</span>
	</div>
{/snippet}

<div class="public-status p-vstack" data-status-page={p.data.page.slug}>
	<header class="head">
		<span class="p-avatar lg p-hue5 p-orgmark mark" aria-hidden="true">{mark}</span>
		<div class="p-vstack title">
			<h1 class="p-h1">{p.data.page.title}</h1>
			{#if p.data.page.description}<p class="p-c2 lead">{p.data.page.description}</p>{/if}
		</div>
		<nav class="nav" aria-label="Status page">
			<a class="p-link" href={p.historyHref}>History</a>
			<a class="p-link" href={p.feedHref}>Atom feed</a>
			{#if p.data.page.subscriptionsEnabled}<a class="p-link" href="#subscribe">Subscribe</a>{/if}
		</nav>
	</header>

	<div class="p-alert {ALERT[overall.tone]} overall" role="status" data-status-overall={p.data.state}>
		<Icon name={TONE_ICON[overall.tone]} class="p-i" />
		<div class="p-alert-body">
			<div class="p-alert-title">{overall.label}</div>
			<div class="p-alert-text">{#if p.data.message}{`${p.data.message} `}{/if}Updated <time datetime={p.data.updatedAt}>{formatDateTime(p.data.updatedAt)}</time></div>
		</div>
	</div>

	{#if p.data.incidents.length}
		<section class="p-card" aria-labelledby="open-incidents">
			<div class="p-card-head"><Icon name="megaphone" class="p-i" /><h2 id="open-incidents" class="p-h4">Open incidents</h2></div>
			<div class="p-list lined">{#each p.data.incidents as incident (incident.id)}{@render incidentRow(incident, true)}{/each}</div>
		</section>
	{/if}

	{#if active.length}
		<section class="p-card" aria-labelledby="maintenance-now">
			<div class="p-card-head"><Icon name="calendar-clock" class="p-i" /><h2 id="maintenance-now" class="p-h4">Maintenance in progress</h2></div>
			<div class="p-list lined">{#each active as m (m.id)}{@render maintenanceRow(m)}{/each}</div>
		</section>
	{/if}

	<section class="p-card" aria-labelledby="components">
		<div class="p-card-head"><Icon name="activity" class="p-i" /><h2 id="components" class="p-h4">Components</h2><span class="p-c3 end">Uptime, 90 days</span></div>
		{#if p.data.components.length}
			<div class="p-list lined">
				{#each p.data.components as c (c.id)}
					{@const look = COMPONENT_STATE[c.state]}
					<div class="component" data-status-component={c.id}>
						<div class="p-hstack line">
							<span class="p-h4 p-ell">{c.name}</span>
							<span class="state" style:--c={toneColor(look.tone)}><span class="p-dot-c"></span>{look.label}</span>
						</div>
						{#if c.description}<span class="p-c3 small">{c.description}</span>{/if}
						<span class="p-uptime bars" role="img" aria-label={`${c.name}: ${formatUptime(c.uptime90d)} uptime over 90 days`}>
							{#each dayBars(c.days) as b, i (b.date)}<i class={[BAR[b.state], i < c.days.length - 30 && "old"]} title={b.title}></i>{/each}
						</span>
						<div class="p-hstack p-c3 small scale">
							<span class="wide">90 days ago</span><span class="narrow">30 days ago</span>
							<span class="rule"></span>
							<span class="p-num">{formatUptime(c.uptime90d)} uptime</span>
							<span class="rule"></span>
							<span>Today</span>
						</div>
					</div>
				{/each}
			</div>
		{:else}
			<div class="p-card-body p-c3">No components yet.</div>
		{/if}
	</section>

	{#if upcoming.length}
		<section class="p-card" aria-labelledby="maintenance-next">
			<div class="p-card-head"><Icon name="calendar-clock" class="p-i" /><h2 id="maintenance-next" class="p-h4">Scheduled maintenance</h2></div>
			<div class="p-list lined">{#each upcoming as m (m.id)}{@render maintenanceRow(m)}{/each}</div>
		</section>
	{/if}

	<section class="p-card" aria-labelledby="history">
		<div class="p-card-head"><Icon name="history" class="p-i" /><h2 id="history" class="p-h4">Incident history</h2><span class="p-c3">past 7 days</span><a class="p-link end small" href={p.historyHref}>All incidents</a></div>
		{#if p.data.recent.length}
			<div class="p-list lined">{#each p.data.recent as incident (incident.id)}{@render incidentRow(incident, false)}{/each}</div>
		{:else}
			<div class="p-card-body p-c3">No incidents in the past 7 days.</div>
		{/if}
	</section>

	{#if p.data.page.subscriptionsEnabled}
		<section id="subscribe" class="p-card" aria-labelledby="subscribe-heading">
			<div class="p-card-head"><Icon name="mail" class="p-i" /><h2 id="subscribe-heading" class="p-h4">Get updates by email</h2></div>
			<div class="p-card-body p-vstack">
				<p class="p-c2 lead">We email you when an incident is posted or updated, and when maintenance starts and ends. You confirm your address first; every email has an unsubscribe link.</p>
				<form
					class="subscribe"
					onsubmit={(event) => {
						event.preventDefault();
						p.onsubscribe?.();
					}}
				>
					<TextField class="field" type="email" label="Email address" placeholder="you@example.com" autocomplete="email" value={p.email ?? ""} oninput={(v) => p.onemail?.(v)} error={p.subscribeError} />
					<Button variant="primary" type="submit" icon="bell" loading={p.subscribing}>Subscribe</Button>
				</form>
				{#if p.subscribed}<div class="p-alert success"><Icon name="circle-check" class="p-i" /><div class="p-alert-body"><div class="p-alert-title">{p.subscribed}</div></div></div>{/if}
			</div>
		</section>
	{/if}
</div>

<style>
	.public-status {
		gap: var(--s4);
		container-type: inline-size;
	}
	.head {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: var(--s2) var(--s3);
		align-items: center;
	}
	.mark {
		width: 40px;
		height: 40px;
		font-size: var(--text-md);
	}
	.title {
		gap: 2px;
	}
	.title .p-h1 {
		overflow-wrap: anywhere;
		text-wrap: balance;
	}
	.lead {
		margin: 0;
	}
	.nav {
		grid-column: 1 / -1;
		display: flex;
		flex-wrap: wrap;
		gap: 4px var(--s4);
		font-size: var(--text-sm);
	}
	.overall {
		padding: var(--s3) var(--s4);
	}
	.overall .p-alert-title {
		font-size: var(--text-lg);
	}
	.end {
		margin-left: auto;
	}
	.small {
		font-size: var(--text-sm);
	}
	.line {
		gap: var(--s2);
		min-width: 0;
	}
	.incident {
		display: grid;
		grid-template-columns: 8px minmax(0, 1fr) auto;
		align-items: start;
		gap: var(--s3);
		height: auto;
		padding: var(--s3);
		color: inherit;
		text-decoration: none;
	}
	.incident .p-dot-c {
		margin-top: 7px;
	}
	.text {
		gap: 2px;
		min-width: 0;
	}
	.body {
		color: var(--text-2);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.component {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: var(--s3);
		border-bottom: 1px solid color-mix(in srgb, var(--line) 60%, transparent);
	}
	.component:last-child {
		border-bottom: 0;
	}
	.state {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin-left: auto;
		flex: none;
		font-size: var(--text-sm);
		color: var(--text-2);
	}
	.state .p-dot-c {
		background: var(--c);
	}
	.bars {
		height: 28px;
	}
	.scale {
		gap: var(--s2);
	}
	.rule {
		flex: 1;
		height: 1px;
		background: var(--line);
	}
	.narrow {
		display: none;
	}
	.subscribe {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: var(--s2);
	}
	.subscribe :global(.field) {
		flex: 1 1 220px;
		min-width: 0;
	}
	/* Narrow (a phone): the last 30 days, so a bar stays wide enough to see. */
	@container (max-width: 520px) {
		.bars > i.old {
			display: none;
		}
		.wide {
			display: none;
		}
		.narrow {
			display: inline;
		}
		.overall .p-alert-title {
			font-size: var(--text-md);
		}
	}
</style>
