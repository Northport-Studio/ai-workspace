<script lang="ts">
	import { onMount } from "svelte";
	import { Banner, Button, DialogBody, DialogFooter, DialogHeader, EmptyState, Meter, Modal, Skeleton, Status, Table, type TableColumn, TextField } from "@yard/shared/ui";
	import { appStateInfo } from "@yard/shared/ui";
	import { formatBytes } from "@yard/shared";
	import { LIMIT_FIELDS, type PublicLabel, PublicHostingState } from "#lib/admin/public-hosting.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const hosting = new PublicHostingState();
	onMount(() => {
		void hosting.load();
		// Traffic and states move on by themselves.
		const timer = setInterval(() => void hosting.load(), 15_000);
		return () => clearInterval(timer);
	});

	/** What is being suspended, and why (asked before it happens; it goes to the audit log). */
	let suspending = $state<{ kind: "label"; label: PublicLabel } | { kind: "org"; id: string; name: string } | null>(null);
	let reason = $state("");

	async function suspend() {
		if (!suspending || !reason.trim()) return;
		const ok = suspending.kind === "label" ? await hosting.suspendLabel(suspending.label.label, reason.trim()) : await hosting.suspendOrg(suspending.id, reason.trim());
		if (!ok) return toasts.show(hosting.error ?? "Could not suspend", "error");
		toasts.show(suspending.kind === "label" ? `${suspending.label.label} no longer answers on the edge` : `Every free name of ${suspending.name} is suspended`);
		suspending = null;
	}

	async function unsuspendLabel(label: PublicLabel) {
		if (await hosting.unsuspendLabel(label.label)) toasts.show(`${label.label} answers again`);
		else toasts.show(hosting.error ?? "Could not lift the suspension", "error");
	}

	async function unsuspendOrg(id: string, name: string) {
		if (await hosting.unsuspendOrg(id)) toasts.show(`${name}'s free names answer again`);
		else toasts.show(hosting.error ?? "Could not lift the suspension", "error");
	}

	async function saveLimits() {
		if (await hosting.saveLimits()) toasts.show("The edge has its new limits");
		else toasts.show(hosting.error ?? "Could not save the limits", "error");
	}

	const LABEL_COLUMNS: TableColumn[] = [
		{ key: "url", label: "Name" },
		{ key: "app", label: "App" },
		{ key: "runner", label: "Computer", width: "160px" },
		{ key: "state", label: "State", width: "120px" },
		{ key: "act", label: "", align: "end", width: "100px" },
	];
	const ORG_COLUMNS: TableColumn[] = [
		{ key: "name", label: "Organization" },
		{ key: "names", label: "Names", align: "end", width: "90px" },
		{ key: "requests", label: "Requests", align: "end", width: "100px" },
		{ key: "traffic", label: "Traffic this month", width: "240px" },
		{ key: "act", label: "", align: "end", width: "120px" },
	];
	const labelRows = $derived(hosting.labels.map((l) => ({ ...l, id: l.label })));
	const view = $derived(hosting.overview);
</script>

<p class="p-c2 admin-lede">Free subdomains on the public edge. The edge only forwards traffic to customers' own computers: it runs no app and keeps no data. Suspending a name or an organization stops it answering within seconds, and is in the audit log.</p>

{#if !view}
	{#if hosting.error}<Banner tone="red">{hosting.error}</Banner>{:else}<Skeleton width={240} />{/if}
{:else}
	<div class="sections" data-page="admin-public-hosting">
		<div class="p-card edge" data-edge-state={view.edge ? (view.edge.online ? "online" : "offline") : "none"}>
			{#if view.edge}
				<div class="admin-cell edge-text">
					<span>Edge: {view.edge.name}</span>
					<span>{view.edge.domain ? `*.${view.edge.domain}` : "No verified domain yet: set one and mark it verified on the computer"}{view.edge.tunnels !== null ? `, ${view.edge.tunnels} ${view.edge.tunnels === 1 ? "tunnel" : "tunnels"} open` : ""}</span>
				</div>
				<Status variant="plain" label={view.edge.online ? "Online" : "Offline"} tone={view.edge.online ? "ok" : "danger"} />
			{:else}
				<span class="p-c2">No edge yet. Turn on Public edge in an official computer's settings (Computers), with the edge's domain marked verified.</span>
			{/if}
		</div>

		<section class="section">
			<div class="admin-filters">
				<h2 class="p-h3 grow">Names</h2>
				<TextField size="sm" label="Filter" placeholder="Filter by name, org or app" value={hosting.filter} oninput={(v) => (hosting.filter = v)} />
			</div>
			{#if hosting.labels.length === 0}
				<EmptyState size="page" icon="globe" title={view.labels.length ? "Nothing matches" : "No free names yet"}>{view.labels.length ? "Try part of a name, organization or app." : "They appear when an app starts on a computer with Free subdomain on."}</EmptyState>
			{:else}
				<div class="p-card admin-table" data-public-labels>
					<Table columns={LABEL_COLUMNS} rows={labelRows} label="Free names">
						{#snippet cell(label, c)}
							{#if c.key === "url"}
								<span class="admin-cell"><span>{label.url}</span><span>{label.org.name}{label.suspendedReason ? ` · suspended: ${label.suspendedReason}` : ""}</span></span>
							{:else if c.key === "app"}
								<span class="p-mono">{label.project.slug}/{label.repo}/{label.app}{label.port !== "web" ? `:${label.port}` : ""}</span>
							{:else if c.key === "runner"}
								<span class="p-c2">{label.runner ? `${label.runner.name}, ${label.runner.mode}` : "not started"}</span>
							{:else if c.key === "state"}
								{@const state = appStateInfo(label.state)}
								{#if label.suspendedAt}<Status label="Suspended" tone="danger" />{:else}<Status label={label.state ? state.label : "Not started"} tone={label.state ? state.tone : "neutral"} />{/if}
							{:else if label.suspendedAt}
								<Button variant="secondary" size="sm" disabled={!!hosting.busy} loading={hosting.busy === `label:${label.label}`} onclick={() => void unsuspendLabel(label)}>Lift</Button>
							{:else}
								<Button variant="danger-ghost" size="sm" disabled={!!hosting.busy} onclick={() => ((suspending = { kind: "label", label }), (reason = ""))}>Suspend</Button>
							{/if}
						{/snippet}
					</Table>
					<div class="admin-table-foot"><span>{hosting.labels.length} of {view.labels.length} names</span></div>
				</div>
			{/if}
		</section>

		<section class="section">
			<h2 class="p-h3">Organizations</h2>
			{#if view.orgs.length === 0}
				<EmptyState size="page" icon="building-2" title="No organization uses the edge yet">Organizations show here once one of their apps has a free name.</EmptyState>
			{:else}
				<div class="p-card admin-table" data-public-orgs>
					<Table columns={ORG_COLUMNS} rows={view.orgs} label="Organizations on the edge">
						{#snippet cell(org, c)}
							{#if c.key === "name"}
								<span class="admin-cell"><span>{org.name}</span><span>/{org.slug}{org.suspendedReason ? ` · suspended: ${org.suspendedReason}` : ""}</span></span>
							{:else if c.key === "names"}
								{org.usage.labels} of {org.usage.labelLimit}
							{:else if c.key === "requests"}
								{org.usage.requests.toLocaleString("en-US")}
							{:else if c.key === "traffic"}
								<Meter label="Traffic this month" value={org.usage.limitBytes ? Math.min(1, org.usage.bytes / org.usage.limitBytes) : null} text="{formatBytes(org.usage.bytes)} of {formatBytes(org.usage.limitBytes)}" />
							{:else if org.suspendedAt}
								<Button variant="secondary" size="sm" disabled={!!hosting.busy} loading={hosting.busy === `org:${org.id}`} onclick={() => void unsuspendOrg(org.id, org.name)}>Lift</Button>
							{:else}
								<Button variant="danger-ghost" size="sm" disabled={!!hosting.busy} onclick={() => ((suspending = { kind: "org", id: org.id, name: org.name }), (reason = ""))}>Suspend org</Button>
							{/if}
						{/snippet}
					</Table>
				</div>
			{/if}
		</section>

		<section class="section" data-edge-limits>
			<h2 class="p-h3">Limits</h2>
			<p class="p-c2 admin-lede">The same in tunnel and proxy mode. Over a limit the edge answers 429 with Retry-After.</p>
			<div class="limits">
				{#each LIMIT_FIELDS as field (field.key)}
					<TextField size="sm" label={field.label} hint={field.hint} value={hosting.limits[field.key] ?? ""} error={hosting.limitError(field.key)} oninput={(v) => (hosting.limits = { ...hosting.limits, [field.key]: v })} />
				{/each}
			</div>
			<div class="save">
				<Button variant="secondary" size="sm" loading={hosting.busy === "limits"} disabled={!!hosting.busy || !hosting.limitsDirty} onclick={() => void saveLimits()}>Save limits</Button>
			</div>
		</section>
	</div>
{/if}

{#if suspending}
	<Modal label="Suspend" width={480} onclose={() => (suspending = null)}>
		<DialogHeader
			title={suspending.kind === "label" ? `Suspend ${suspending.label.label}?` : `Suspend every name of ${suspending.name}?`}
			description={suspending.kind === "label" ? "The edge answers “not found” for it within seconds. The app keeps running on its computer." : "Every free name of this organization stops answering, and no new one is given out until you lift it."}
		/>
		<DialogBody>
			<TextField label="Reason (in the audit log)" value={reason} autofocus oninput={(v) => (reason = v)} onenter={() => void suspend()} />
		</DialogBody>
		<DialogFooter>
			<Button variant="ghost" size="sm" onclick={() => (suspending = null)}>Cancel</Button>
			<Button variant="primary" size="sm" disabled={!reason.trim() || !!hosting.busy} loading={!!hosting.busy} onclick={() => void suspend()}>Suspend</Button>
		</DialogFooter>
	</Modal>
{/if}

<style>
	.sections,
	.section {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
	}
	.sections {
		gap: var(--s5);
	}
	.section h2 {
		margin: 0;
	}
	.grow {
		flex: 1;
	}
	.edge {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s3);
		padding: var(--s3) var(--s4);
	}
	.edge-text {
		flex: 1;
		min-width: 200px;
	}
	.limits {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--s2);
	}
	.save {
		display: flex;
		justify-content: flex-end;
	}
	@media (max-width: 560px) {
		.limits {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
