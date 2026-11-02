<script lang="ts">
	import { BottomPanel, FooterBar, FooterButton, GitPanelRow, HealthCard, HistoryList, type HealthTab } from "@yard/shared/ui";

	let p: {
		kind?: string;
		variant?: string;
		canRevert?: boolean;
		title?: string;
		tab?: string;
		repo?: string;
		container?: string;
		branch?: string;
		additions?: number;
		deletions?: number;
		actionLabel?: string;
		actionDisabled?: boolean;
		scenario?: string;
	} = $props();

	const commits = [
		{ sha: "a91f2c0d", short: "a91f2c", message: "Linked support thread", isHead: true, when: "2m ago" },
		{ sha: "7be4410a", short: "7be441", message: "Moved the bulk select sketch into the Asset grid context and renamed the frame", isHead: false, when: "1h ago" },
		{ sha: "01aa3f9e", short: "01aa3f", message: "Workspace created", isHead: false, when: "Mon" },
	];

	let healthTab = $state<HealthTab>("connection");
	$effect(() => {
		healthTab = (p.tab ?? "connection") as HealthTab;
	});
	const GB = 1024 ** 3;
	const host = { cpuPercent: 12.4, load1: 0.82, memUsedBytes: 5.1 * GB, memTotalBytes: 16 * GB, diskUsedBytes: 212 * GB, diskTotalBytes: 500 * GB };
	const health: Record<string, Record<string, unknown>> = {
		healthy: { apiMs: 24, runnerMs: 61, lastReply: "2 s ago", trips: [22, 31, 24, 28, 90, 26, 23, 41, 25, 24, 27, 24], runner: "online", host, persisted: true, lastSync: "3m ago" },
		lagging: { apiMs: 920, runnerMs: null, lastReply: "14 s ago", replyAge: "late", trips: [24, 26, 180, 420, 920], runner: "online", readOnly: true, lag: "no reply from the API", persisted: true, lastSync: "3m ago" },
		"runner offline": { apiMs: 24, runnerMs: null, lastReply: "1 s ago", runner: "offline", readOnly: true, persisted: true, lastSync: "yesterday" },
		"not synced": { apiMs: 24, runnerMs: 40, lastReply: "1 s ago", runner: "online", persisted: false },
		"small machine": { apiMs: 24, runnerMs: 40, lastReply: "1 s ago", runner: "online", host: { ...host, cpuPercent: 31, load1: 0.9, memUsedBytes: 1.4 * GB, memTotalBytes: 2 * GB, diskUsedBytes: 12 * GB, diskTotalBytes: 40 * GB }, sizeWarning: "This runner has 2 GB of memory; agents need at least 4 GB.", persisted: true, lastSync: "1m ago" },
		busy: { apiMs: 31, runnerMs: 58, lastReply: "1 s ago", runner: "online", host: { ...host, cpuPercent: 94, load1: 7.4, memUsedBytes: 14.9 * GB, diskUsedBytes: 96 * GB, load: "pressured", queueLength: 12, runningTurns: 4 }, load: { level: "high", reasons: ["cpu", "memory"] }, persisted: true, lastSync: "1m ago" },
		"at CPU limit": { apiMs: 28, runnerMs: 44, lastReply: "1 s ago", runner: "online", host: { ...host, cpuPercent: 31, load1: 2.1, memUsedBytes: 6.2 * GB, diskUsedBytes: 96 * GB }, load: { level: "critical", reasons: ["cpu-limit"], box: null }, boxes: [{ container: null, cpuPercent: 195, cpuLimit: 2, memBytes: 1.1 * GB, memLimitBytes: 2 * GB }], persisted: true, lastSync: "1m ago" },
	};
	const hc = $derived(health[p.scenario ?? "healthy"] ?? health.healthy!);
</script>

{#if p.kind === "FooterBar"}
	<div class="w-full rounded-panel border border-line">
		<FooterBar>
			{#snippet left()}
				<FooterButton label="a91f2c on main" dot="accent" onclick={() => {}} />
				{#if p.scenario !== "clean"}<FooterButton label="3 unsaved" tone="warn" onclick={() => {}} /><FooterButton label="1 conflict" dot="danger" onclick={() => {}} />{/if}
				<FooterButton label="Files" icon="folder" onclick={() => {}} />
				<FooterButton label="Git" icon="branch" onclick={() => {}} />
				<FooterButton label="Terminal" icon="terminal" active onclick={() => {}} />
			{/snippet}
			{#snippet right()}
				<FooterButton label="Send feedback" icon="megaphone" onclick={() => {}} />
				<FooterButton label="northport-gpu-01" icon="server" mono onclick={() => {}} />
				<FooterButton label="Connected" dot="ok" onclick={() => {}} />
			{/snippet}
		</FooterBar>
	</div>
{:else if p.kind === "FooterButton"}
	<div class="flex flex-wrap items-center gap-2">
		<FooterButton label={p.title || "Connected"} dot={p.variant === "status" ? "ok" : undefined} icon={p.variant === "action" ? "terminal" : undefined} tone={p.variant === "warn" ? "warn" : "default"} active={p.canRevert} onclick={() => {}} />
	</div>
{:else if p.kind === "BottomPanel"}
	<div class="w-full rounded-panel border border-line">
		<BottomPanel height={200} onclose={() => {}}>
			{#snippet tabs()}<span class="px-2 text-small text-fg">Terminal</span>{/snippet}
			<p class="m-0 p-3 font-mono text-small text-fg-muted">$ the panel's content scrolls here</p>
		</BottomPanel>
	</div>
{:else if p.kind === "HistoryList"}
	<div class="w-[380px] self-start rounded-panel border border-line-strong bg-surface p-[8px] shadow-overlay">
		{#if p.variant === "loading"}
			<HistoryList commits={[]} loading onrevert={() => {}} />
		{:else if p.variant === "empty"}
			<HistoryList commits={[]} title={p.title || "Project history"} empty="No commits yet. The first save creates one." onrevert={() => {}} />
		{:else}
			<HistoryList {commits} canRevert={p.canRevert ?? true} onrevert={() => {}} onopen={() => {}} />
		{/if}
	</div>
{:else if p.kind === "HealthCard"}
	<div class="w-[300px] rounded-panel border border-line-strong bg-surface shadow-overlay">
		<HealthCard {...hc as any} tab={healthTab} ontab={(t) => (healthTab = t)} onlimits={() => {}} />
	</div>
{:else if p.kind === "GitPanelRow"}
	<div class="max-w-[460px]">
		<GitPanelRow
			repo={p.repo ?? "northport/atlas"}
			container={p.container ?? "Undo for bulk delete"}
			branch={p.branch ?? "ctr/undo-for-bulk-delete"}
			additions={p.additions ?? 96}
			deletions={p.deletions ?? 12}
			actionLabel={p.actionLabel ?? "Open PR"}
			actionDisabled={p.actionDisabled}
			onaction={() => {}}
		/>
	</div>
{/if}
