<script lang="ts">
	import { onMount } from "svelte";
	import { Banner, Button, DialogBody, DialogFooter, DialogHeader, EmptyState, Modal, SettingsHeading, SettingRow, Skeleton, Status, TextField } from "@yard/shared/ui";
	import { appStateInfo } from "@yard/shared/ui";
	import { bytesText, LIMIT_FIELDS, type PublicLabel, PublicHostingState } from "#lib/admin/public-hosting.svelte.ts";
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

	const view = $derived(hosting.overview);
	const labelMeta = (l: PublicLabel) =>
		[`${l.org.name}`, `${l.project.slug}/${l.repo}/${l.app}${l.port !== "web" ? `:${l.port}` : ""}`, l.runner ? `${l.runner.name}, ${l.runner.mode}` : "not started", l.visibility === "public" ? "public" : l.visibility === "team" ? "team only" : null, l.suspendedReason ? `suspended: ${l.suspendedReason}` : null]
			.filter(Boolean)
			.join(" · ");
</script>

<SettingsHeading first title="Public hosting" description="Free subdomains on the public edge. The edge only forwards traffic to customers' own computers: it runs no app and keeps no data. Suspending a name or an organization stops it answering within seconds, and is in the audit log." />

{#if !view}
	{#if hosting.error}<Banner tone="red">{hosting.error}</Banner>{:else}<Skeleton width={240} />{/if}
{:else}
	<div class="flex flex-col gap-[16px]" data-page="admin-public-hosting">
		<div class="flex flex-wrap items-center gap-3 rounded-(--r-3) border border-line bg-(--panel) px-4 py-3" data-edge-state={view.edge ? (view.edge.online ? "online" : "offline") : "none"}>
			{#if view.edge}
				<div class="flex min-w-[200px] flex-1 flex-col gap-0.5">
					<span class="text-(length:--text-md)/(--lh) font-medium">Edge: {view.edge.name}</span>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{view.edge.domain ? `*.${view.edge.domain}` : "No verified domain yet: set one and mark it verified on the computer"}{view.edge.tunnels !== null ? `, ${view.edge.tunnels} ${view.edge.tunnels === 1 ? "tunnel" : "tunnels"} open` : ""}</span>
				</div>
				<Status variant="plain" label={view.edge.online ? "Online" : "Offline"} tone={view.edge.online ? "ok" : "danger"} />
			{:else}
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">No edge yet. Turn on Public edge in an official computer's settings (Computers), with the edge's domain marked verified.</span>
			{/if}
		</div>

		<div class="flex flex-col gap-[8px]">
			<div class="flex flex-wrap items-center justify-between gap-[8px]">
				<h3 class="m-0 text-h3 font-semibold">Names</h3>
				<TextField size="sm" placeholder="Filter by name, org or app" value={hosting.filter} oninput={(v) => (hosting.filter = v)} />
			</div>
			{#if hosting.labels.length === 0}
				<EmptyState>{view.labels.length ? "Nothing matches." : "No free names yet. They appear when an app starts on a computer with Free subdomain on."}</EmptyState>
			{:else}
				<div class="flex flex-col gap-[6px]" data-public-labels>
					{#each hosting.labels as label (label.label)}
						{@const state = appStateInfo(label.state)}
						<SettingRow variant="list" label={label.url} description={labelMeta(label)} busy={hosting.busy === `label:${label.label}`}>
							{#snippet lead()}
								{#if label.suspendedAt}<Status variant="icon" label="Suspended" tone="danger" />{:else}<Status variant="icon" label={label.state ? state.label : "Not started"} tone={label.state ? state.tone : "neutral"} />{/if}
							{/snippet}
							{#snippet actions()}
								{#if label.suspendedAt}
									<Button variant="secondary" size="sm" disabled={!!hosting.busy} onclick={() => void unsuspendLabel(label)}>Lift</Button>
								{:else}
									<Button variant="ghost" size="sm" class="text-danger-text" disabled={!!hosting.busy} onclick={() => ((suspending = { kind: "label", label }), (reason = ""))}>Suspend</Button>
								{/if}
							{/snippet}
						</SettingRow>
					{/each}
				</div>
			{/if}
		</div>

		<div class="flex flex-col gap-[8px]">
			<h3 class="m-0 text-h3 font-semibold">Organizations</h3>
			{#if view.orgs.length === 0}
				<EmptyState>No organization uses the edge yet.</EmptyState>
			{:else}
				<div class="flex flex-col gap-[6px]" data-public-orgs>
					{#each view.orgs as org (org.id)}
						<SettingRow variant="list" label={org.name} description="{org.usage.labels} of {org.usage.labelLimit} names · {org.usage.requests.toLocaleString("en-US")} requests{org.suspendedReason ? ` · suspended: ${org.suspendedReason}` : ''}" value="{bytesText(org.usage.bytes)} of {bytesText(org.usage.limitBytes)} this month" busy={hosting.busy === `org:${org.id}`}>
							{#snippet actions()}
								{#if org.suspendedAt}
									<Button variant="secondary" size="sm" disabled={!!hosting.busy} onclick={() => void unsuspendOrg(org.id, org.name)}>Lift</Button>
								{:else}
									<Button variant="ghost" size="sm" class="text-danger-text" disabled={!!hosting.busy} onclick={() => ((suspending = { kind: "org", id: org.id, name: org.name }), (reason = ""))}>Suspend org</Button>
								{/if}
							{/snippet}
						</SettingRow>
					{/each}
				</div>
			{/if}
		</div>

		<div class="flex flex-col gap-[8px]" data-edge-limits>
			<h3 class="m-0 text-h3 font-semibold">Limits</h3>
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">The same in tunnel and proxy mode. Over a limit the edge answers 429 with Retry-After.</p>
			<div class="grid grid-cols-2 gap-[8px] max-[560px]:grid-cols-1">
				{#each LIMIT_FIELDS as field (field.key)}
					<TextField size="sm" label={field.label} hint={field.hint} value={hosting.limits[field.key] ?? ""} error={hosting.limitError(field.key)} oninput={(v) => (hosting.limits = { ...hosting.limits, [field.key]: v })} />
				{/each}
			</div>
			<div class="flex justify-end">
				<Button variant="secondary" size="sm" loading={hosting.busy === "limits"} disabled={!!hosting.busy || !hosting.limitsDirty} onclick={() => void saveLimits()}>Save limits</Button>
			</div>
		</div>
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
