<script lang="ts">
	/*
	 * Runs › Running's body (W44): on the left what agents left running (RunningRow, Open / Stop) and the org's
	 * machines; on the right the chosen entry's log panel with Open, Open on phone (its QR code), Restart, Stop and Ask
	 * about this. A phone stacks the two. The page makes `RunningView`.
	 */
	import { Button, EmptyState, LogView, MachineMeter, QrCode, RunningRow } from "@yard/shared/ui";
	import { diskGauge } from "./kpis.ts";
	import type { RunningEntry, RunningView } from "./running.svelte.ts";

	interface Props {
		view: RunningView;
		phone?: boolean;
		machinesHref: string;
		onopen: (entry: RunningEntry) => void;
		/** Puts the question in Ask; the person sends it. */
		onask?: (entry: RunningEntry | null) => void;
		/** Open is waiting for a signed address. */
		opening?: string | null;
	}

	let { view, phone = false, machinesHref, onopen, onask, opening = null }: Props = $props();

	const sel = $derived(view.selected);
	const noOutput = $derived(sel ? view.noOutput(sel) : null);
	$effect(() => view.follow(sel));
	const kindOf = (e: RunningEntry) => (e.item.kind === "app" && e.item.database ? "database" : e.item.kind);
</script>

<div class="y-running" class:phone>
	<div class="y-left">
		<section class="p-card" aria-label="Running">
			<header class="p-card-head">
				<span>Running</span>
				<span class="p-c3 p-num">{view.entries.length}</span>
				<span class="p-card-actions">
					{#if onask}<Button variant="ghost" size="sm" icon="bot" onclick={() => onask(null)}>Ask</Button>{/if}
					<Button variant="secondary" size="sm" disabled={!view.idle.length || !view.canEdit} onclick={() => void view.stopIdle()}>Stop all idle</Button>
				</span>
			</header>
			{#if view.error}
				<p class="p-card-body p-c3 m-0">{view.error}</p>
			{:else if view.loaded && !view.entries.length}
				<EmptyState title="Nothing is running">Dev servers your agents start and the apps your projects run show here.</EmptyState>
			{:else if !view.loaded}
				<p class="p-card-body p-c3 m-0">Loading…</p>
			{:else}
				{#each view.entries as e (e.key)}
					<RunningRow
						kind={kindOf(e)}
						title={e.item.title}
						detail={e.item.detail}
						project={e.project.key}
						idle={e.item.idle}
						selected={sel?.key === e.key}
						stopping={view.stopping.includes(e.key)}
						opening={opening === e.key}
						onselect={() => view.select(e.key)}
						onopen={view.canOpen(e) ? () => onopen(e) : undefined}
						onstop={view.canEdit ? () => void view.stop(e) : undefined}
					/>
				{/each}
			{/if}
		</section>

		<section class="p-card" aria-label="Machines">
			<header class="p-card-head">
				<span>Machines</span>
				<span class="p-c3 p-num">{view.onlineMachines} of {view.machines.length} online</span>
				<span class="p-card-actions"><Button variant="ghost" size="sm" href={machinesHref}>Manage</Button></span>
			</header>
			{#each view.machines.filter((m) => m.kind !== "phone") as m (m.id)}
				{@const disk = diskGauge(m.disk)}
				<MachineMeter name={m.name} kind={m.kind === "computer" ? "computer" : "box"} detail={[m.owner?.name, m.region].filter(Boolean).join(" · ")} online={m.online} gauges={disk ? [disk] : []} />
			{:else}
				<p class="p-card-body p-c3 m-0">No machines yet.</p>
			{/each}
		</section>
	</div>

	<section class="p-card y-panel" aria-label="Log">
		{#if sel}
			<header class="p-card-head">
				<span class="p-mono truncate">{sel.item.title}</span>
				<span class="p-card-actions">
					{#if view.canOpen(sel)}
						<Button variant="ghost" size="sm" icon="external-link" loading={opening === sel.key} onclick={() => onopen(sel)}>Open</Button>
						<Button variant="ghost" size="sm" icon="smartphone" onclick={() => void view.openOnPhone(sel)}>Open on phone</Button>
					{/if}
					{#if view.canRestart(sel)}<Button variant="ghost" size="sm" icon="rotate-ccw" loading={view.restarting} onclick={() => void view.restart(sel)}>Restart</Button>{/if}
					{#if onask}<Button variant="ghost" size="sm" icon="bot" onclick={() => onask(sel)}>Ask about this</Button>{/if}
				</span>
			</header>
			<div class="p-c3 y-origin">{sel.item.detail} · {sel.project.name}</div>
			{#if view.phone}
				<div class="y-phone">
					<QrCode modules={view.phone.modules} label="QR code to open {view.phone.label} on a phone" size={phone ? 156 : 180} />
					<div class="min-w-0">
						<div>Scan with your phone's camera to open {view.phone.label}.</div>
						<div class="p-c3 p-mono y-url">{view.phone.url}</div>
						<Button variant="ghost" size="sm" onclick={() => view.closePhone()}>Done</Button>
					</div>
				</div>
			{/if}
			<div class="y-log">
				{#if noOutput}
					<p class="p-c3">{noOutput}</p>
				{:else}
					<LogView lines={view.logLines} loading={view.logsLoading} error={view.logsError} live title="Output" />
				{/if}
			</div>
		{:else}
			<EmptyState title="Pick something running">Its output shows here.</EmptyState>
		{/if}
	</section>
</div>

<style>
	.y-running {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
		gap: 14px;
		padding: 14px 20px 24px;
		align-items: start;
		min-width: 0;
	}
	.y-running.phone {
		grid-template-columns: minmax(0, 1fr);
		padding: 10px 12px 20px;
	}
	.y-left {
		display: flex;
		flex-direction: column;
		gap: 14px;
		min-width: 0;
	}
	.y-panel {
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.y-origin {
		padding: 6px 14px 0;
		font-size: var(--text-sm);
	}
	.y-phone {
		display: flex;
		gap: 14px;
		align-items: center;
		padding: 12px 14px;
		border-bottom: 1px solid var(--line);
	}
	.y-url {
		font-size: var(--text-sm);
		overflow-wrap: anywhere;
		margin: 4px 0;
	}
	.y-log {
		padding: 10px 14px 14px;
		min-height: 260px;
		display: flex;
		flex-direction: column;
	}
</style>
