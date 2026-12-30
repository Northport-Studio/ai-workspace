<!--
	An incident's timeline (A63): its title, status and impact, whether it is on the public page, its updates newest
	first, and the form that posts the next update (and moves its status). Stateless: the Status page passes
	`IncidentsState`'s incident and update form, and takes the changes.
-->
<script lang="ts">
	import type { Incident, IncidentStatus } from "@yard/shared/contract";
	import { formatDuration, IMPACT, INCIDENT_STATUS } from "@yard/shared/status";
	import { Badge, Button, Icon, IconButton, Segmented, Switch, TextArea } from "@yard/shared/ui";
	import { badgeTone, shortTime, toneColor } from "#lib/status/look.ts";

	interface Props {
		incident: Incident;
		/** Component names by id, for what it affects. */
		componentNames?: Record<string, string>;
		update: { status: IncidentStatus; body: string };
		busy?: string | null;
		onupdate: (patch: Partial<{ status: IncidentStatus; body: string }>) => void;
		onpost: () => void;
		onpublish: (published: boolean) => void;
		onclose?: () => void;
	}

	let p: Props = $props();

	const STATUSES = (Object.keys(INCIDENT_STATUS) as IncidentStatus[]).map((value) => ({ value, label: INCIDENT_STATUS[value].label }));
	const status = $derived(INCIDENT_STATUS[p.incident.status]);
	const affected = $derived(p.incident.componentIds.map((id) => p.componentNames?.[id]).filter(Boolean).join(", ") || "All components");
	const updates = $derived([...p.incident.updates].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
</script>

<div class="p-card" data-incident-timeline={p.incident.id}>
	<div class="p-card-head">
		<Icon name="megaphone" class="p-i" />
		<span class="p-h4 p-ell">{p.incident.title}</span>
		<Badge tone={badgeTone(status.tone)}>{status.label}</Badge>
		{#if p.onclose}<IconButton label="Close incident" onclick={p.onclose}><Icon name="x" size={14} /></IconButton>{/if}
	</div>
	<div class="p-card-body p-vstack">
		<dl class="p-kv">
			<dt>Impact</dt>
			<dd><Badge tone={badgeTone(IMPACT[p.incident.impact].tone)}>{IMPACT[p.incident.impact].label}</Badge></dd>
			<dt>Affects</dt>
			<dd>{affected}</dd>
			<dt>Started</dt>
			<dd>{shortTime(p.incident.startedAt)}{#if p.incident.resolvedAt}<span class="p-c3">· lasted {formatDuration(p.incident.startedAt, p.incident.resolvedAt).toLowerCase()}</span>{/if}</dd>
			<dt>Public</dt>
			<dd><Switch checked={p.incident.published} label="On the public page" disabled={p.busy === "publish"} onchange={p.onpublish} /><span class="p-c3">{p.incident.published ? "On the page; subscribers are emailed updates" : "A draft: only your team sees it"}</span></dd>
		</dl>
		{#if p.incident.autoCreated}<div class="p-alert info"><Icon name="info" class="p-i" /><div class="p-alert-body"><div class="p-alert-title">Opened by failing health checks</div>{#if p.incident.internalNote}<div class="p-alert-text">{p.incident.internalNote}</div>{/if}</div></div>{/if}

		{#if p.incident.status !== "resolved" || p.update.body}
			<div class="p-vstack post" data-incident-update-form>
				<Segmented items={STATUSES} value={p.update.status} onchange={(v) => p.onupdate({ status: v as IncidentStatus })} size="sm" role="radio" label="Status" />
				<TextArea value={p.update.body} rows={3} ariaLabel="Update" placeholder="What do you know now? This is shown on the page." oninput={(body) => p.onupdate({ body })} />
				<div><Button size="sm" variant="primary" icon="send" disabled={!p.update.body.trim()} loading={p.busy === "update"} onclick={p.onpost}>Post update</Button></div>
			</div>
		{/if}

		<ol class="timeline">
			{#each updates as u (u.id)}
				{@const look = INCIDENT_STATUS[u.status]}
				<li data-incident-update={u.id}>
					<span class="p-dot-c" style:--c={toneColor(look.tone)}></span>
					<div class="p-vstack gap">
						<div class="p-hstack"><span class="p-h4">{look.label}</span><span class="p-c3">{shortTime(u.createdAt)}</span></div>
						<p class="body">{u.body}</p>
					</div>
				</li>
			{/each}
		</ol>
	</div>
</div>

<style>
	.post {
		padding: var(--s2) 0;
		border-bottom: 1px solid var(--line);
	}
	.timeline {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--s3);
	}
	.timeline > li {
		display: grid;
		grid-template-columns: 8px minmax(0, 1fr);
		gap: var(--s2);
		align-items: start;
	}
	.timeline .p-dot-c {
		margin-top: 6px;
	}
	.gap {
		gap: 2px;
	}
	.body {
		margin: 0;
		white-space: pre-wrap;
		color: var(--text-2);
	}
</style>
