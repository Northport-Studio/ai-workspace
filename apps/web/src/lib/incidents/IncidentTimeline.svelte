<!--
	An incident's timeline (A63): its title, status and impact, whether it is on the public page, its updates newest
	first, and the form that posts the next update (and moves its status). "Draft update" asks the agent for the next
	update from the health blocks' states; its draft shows with Accept / Edit / Discard. Stateless: the Status page
	passes `IncidentsState`'s incident, update form and draft, and takes the changes.
-->
<script lang="ts">
	import type { Incident, IncidentDraft, IncidentStatus } from "@yard/shared/contract";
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
		/** The agent's update draft, while one is shown. */
		draft?: IncidentDraft | null;
		/** The draft as it is being edited; null while shown as written. */
		draftEdit?: { status: IncidentStatus; body: string } | null;
		/** "Draft update": shown when given. */
		ondraft?: () => void;
		onaccept?: () => void;
		oneditdraft?: () => void;
		ondraftchange?: (patch: Partial<{ status: IncidentStatus; body: string }>) => void;
		ondiscard?: () => void;
	}

	let p: Props = $props();

	const STATUSES = (Object.keys(INCIDENT_STATUS) as IncidentStatus[]).map((value) => ({ value, label: INCIDENT_STATUS[value].label }));
	const status = $derived(INCIDENT_STATUS[p.incident.status]);
	const affected = $derived(p.incident.componentIds.map((id) => p.componentNames?.[id]).filter(Boolean).join(", ") || "All components");
	const updates = $derived([...p.incident.updates].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
	const drafted = $derived(p.draft?.draft ?? null);
	const nextLook = $derived(INCIDENT_STATUS[drafted?.nextStatus ?? p.incident.status]);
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

		{#if p.draft}
			<div class="p-vstack draft" data-incident-draft={p.draft.status}>
				<div class="p-hstack">
					<Icon name="bot" class="p-i" />
					<span class="p-h4">Drafted update</span>
					{#if p.draft.status === "pending"}<span class="p-c3">The agent is reading the health checks…</span>
					{:else if p.draft.status === "error"}<Badge tone="danger">Could not draft</Badge>
					{:else if !p.draftEdit}<Badge tone={badgeTone(nextLook.tone)}>{nextLook.label}</Badge>{/if}
				</div>
				{#if p.draft.status === "pending"}
					<div class="p-skel line" aria-hidden="true"></div>
					<div class="p-skel line short" aria-hidden="true"></div>
				{:else if p.draft.status === "error"}
					<p class="body">{p.draft.error ?? "The agent could not write an update."}</p>
				{:else if p.draftEdit}
					<Segmented items={STATUSES} value={p.draftEdit.status} onchange={(v) => p.ondraftchange?.({ status: v as IncidentStatus })} size="sm" role="radio" label="Status" />
					<TextArea value={p.draftEdit.body} rows={3} ariaLabel="Drafted update" oninput={(body) => p.ondraftchange?.({ body })} />
				{:else}
					<p class="body">{drafted?.update ?? "The agent wrote no update text. Edit it, or discard it."}</p>
				{/if}
				<div class="p-hstack">
					{#if p.draft.status === "ready"}
						<Button size="sm" variant="primary" icon="check" disabled={p.draftEdit ? !p.draftEdit.body.trim() : !drafted?.update} loading={p.busy === "draft-accept"} onclick={p.onaccept}>Accept</Button>
						{#if !p.draftEdit}<Button size="sm" icon="pencil" onclick={p.oneditdraft}>Edit</Button>{/if}
					{/if}
					<Button size="sm" variant="ghost" icon="x" onclick={p.ondiscard}>Discard</Button>
				</div>
			</div>
		{/if}

		{#if p.incident.status !== "resolved" || p.update.body}
			<div class="p-vstack post" data-incident-update-form>
				<Segmented items={STATUSES} value={p.update.status} onchange={(v) => p.onupdate({ status: v as IncidentStatus })} size="sm" role="radio" label="Status" />
				<TextArea value={p.update.body} rows={3} ariaLabel="Update" placeholder="What do you know now? This is shown on the page." oninput={(body) => p.onupdate({ body })} />
				<div class="p-hstack">
					<Button size="sm" variant="primary" icon="send" disabled={!p.update.body.trim()} loading={p.busy === "update"} onclick={p.onpost}>Post update</Button>
					{#if p.ondraft}<Button size="sm" icon="bot" disabled={p.draft?.status === "pending"} loading={p.busy === "draft"} onclick={p.ondraft} data-draft-update>Draft update</Button>{/if}
				</div>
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
	.draft {
		padding: var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r-2);
		background: var(--panel);
	}
	.draft .line {
		height: 12px;
	}
	.draft .short {
		width: 60%;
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
