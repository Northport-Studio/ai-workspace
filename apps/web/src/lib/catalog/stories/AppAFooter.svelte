<script lang="ts">
	import { BottomPanel, FooterBar, FooterButton, GitPanelRow, HealthCard, HistoryList, SavePanel, type HealthTab } from "@yard/shared/ui";

	let p: {
		kind?: string;
		variant?: string;
		historyOpen?: boolean;
		saveOpen?: boolean;
		label?: string;
		dot?: string;
		tone?: string;
		active?: boolean;
		mono?: boolean;
		canRevert?: boolean;
		title?: string;
		tab?: string;
		open?: boolean;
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
	const changes = ["Edited note “Bulk select”", "Moved 2 blocks", "Added link block"];

	let histOpen = $state(false);
	let saveOpen = $state(false);
	let saveMessage = $state("");
	$effect(() => {
		histOpen = p.historyOpen ?? false;
	});
	$effect(() => {
		saveOpen = p.saveOpen ?? false;
	});

	let panel = $state<"git" | "term" | null>("git");
	$effect(() => {
		panel = p.open === false ? null : ((p.tab ?? "git") as "git" | "term");
	});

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
	<div class="pt-[150px]">
		<FooterBar>
			{#snippet left()}
				<FooterButton label="a91f2c on main" dot="accent" active={histOpen} onclick={() => ((histOpen = !histOpen), (saveOpen = false))} />
				<FooterButton label="3 unsaved changes" tone="amber" onclick={() => ((saveOpen = !saveOpen), (histOpen = false))} />
				<FooterButton label="Git" active={panel === "git"} onclick={() => (panel = panel === "git" ? null : "git")} />
				<FooterButton label="Terminal" active={panel === "term"} onclick={() => (panel = panel === "term" ? null : "term")} />
				{#if histOpen}
					<div class="absolute bottom-[38px] left-[8px] z-[25] max-h-[320px] w-[380px] overflow-auto rounded-panel border border-line-strong bg-surface p-[8px] shadow-overlay">
						<HistoryList {commits} onrevert={() => {}} />
					</div>
				{/if}
				{#if saveOpen}
					<div class="absolute bottom-[38px] left-[120px] z-[26] w-[340px] rounded-panel border border-line-strong bg-surface p-[12px] shadow-overlay">
						<SavePanel {changes} message={saveMessage} oninput={(v) => (saveMessage = v)} onsave={() => (saveOpen = false)} />
					</div>
				{/if}
			{/snippet}
			{#snippet right()}
				<FooterButton label="northport-gpu-01" icon="server" mono onclick={() => {}} />
				<FooterButton label="Healthy" dot="green" onclick={() => {}} />
			{/snippet}
		</FooterBar>
	</div>
{:else if p.kind === "FooterButton"}
	<FooterButton label={p.label ?? "Terminal"} dot={(p.dot && p.dot !== "none" ? p.dot : undefined) as "green"} tone={(p.tone || "default") as "default"} active={p.active} mono={p.mono} onclick={() => {}} />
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
{:else if p.kind === "BottomPanel"}
	<div class="flex min-h-[260px] flex-col justify-end">
		{#if panel}
			<BottomPanel onclose={() => (panel = null)}>
				{#snippet tabs()}
					{#each [["git", "Git"], ["term", "Terminal"]] as const as [id, label] (id)}
						<button type="button" onclick={() => (panel = id)} class="whitespace-nowrap rounded-control border-none px-[10px] py-[4px] font-mono text-small {panel === id ? 'bg-surface-hover text-fg' : 'bg-transparent text-fg-muted'}">
							{label}
						</button>
					{/each}
				{/snippet}
				{#if panel === "git"}
					<div class="flex flex-col gap-[6px] px-[12px] py-[8px]">
						<GitPanelRow repo="northport/atlas" container="Undo for bulk delete" branch="ctr/undo-for-bulk-delete" additions={96} deletions={12} actionLabel="Open PR" onaction={() => {}} />
						<GitPanelRow repo="northport/design-system" container="Asset grid keyboard navigation" branch="ctr/asset-grid-keyboard-navigation" additions={184} deletions={37} actionLabel="View diff" onaction={() => {}} />
					</div>
				{:else}
					<div class="px-[12px] py-[8px] font-mono text-small text-fg-muted">Workspace shell on northport-gpu-01</div>
				{/if}
			</BottomPanel>
		{/if}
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
