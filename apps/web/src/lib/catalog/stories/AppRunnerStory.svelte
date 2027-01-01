<script lang="ts">
	import {
		Button,
		Icon,
		IconButton,
		OfflineBanner,
		RunnerBusyList,
		RunnerDeviceChange,
		RunnerRow,
		RunnerUpdateDialog,
		RunnerVaultApproval,
	} from "@yard/shared/ui";

	let {
		kind = "RunnerRow",
		// RunnerRow
		runnerKind = "org",
		online = true,
		workspaces = 3,
		vault = "none",
		extra = "none",
		trailingKind = "none",
		// OfflineBanner
		runnerName = "yard-server-01",
		lastSynced = "4 min ago",
		storage = "unknown",
		// RunnerBusyList
		hidden = 2,
		// RunnerDeviceChange
		waiting = true,
		busy = "none",
		hasPinned = true,
		// RunnerVaultApproval: the card a chat link pointed at
		highlight = false,
		// RunnerUpdateDialog
		open = false,
		updateVariant = "busy",
	}: {
		kind?: string;
		runnerKind?: string;
		online?: boolean;
		workspaces?: number;
		vault?: string;
		extra?: string;
		trailingKind?: string;
		runnerName?: string;
		lastSynced?: string;
		storage?: string;
		hidden?: number;
		waiting?: boolean;
		busy?: string;
		hasPinned?: boolean;
		highlight?: boolean;
		open?: boolean;
		updateVariant?: string;
	} = $props();

	let shown = $state(false);
	$effect(() => {
		shown = open;
	});
	const specs: Record<string, string> = {
		official: "4 vCPU, 16 GB, included in plan",
		"official-pro": "16 vCPU, 64 GB, A10G GPU, metered",
		org: "Linux, 16 CPU, 64 GB, v0.26.0",
		personal: "Windows, 16 CPU, 64 GB, RTX 4080",
	};
	const names: Record<string, string> = { official: "yard-standard", "official-pro": "yard-gpu", org: "northport-01", personal: "alex-desktop" };
	const kindProp = $derived(runnerKind as "org");
</script>

{#if kind === "RunnerRow"}
	<div class="flex w-full max-w-[760px] flex-col">
		<RunnerRow
			name={names[runnerKind] ?? "northport-01"}
			kind={kindProp}
			owner={runnerKind === "personal" ? "Alex" : undefined}
			spec={specs[runnerKind] ?? specs.org!}
			{workspaces}
			{online}
			lastSeen={online ? undefined : "3h ago"}
			vault={vault === "none" ? undefined : (vault as "holder")}
			warning={extra === "warning" ? "This computer has 2 GB of memory; agents need at least 4 GB." : undefined}
			notice={extra === "update available" ? "Update available: 0.2.0 (you have 0.1.0)" : undefined}
			problem={extra === "problem"
				? "RUNNER_DATA_DIR is /var/lib/yard-2, but this container only shares /var/lib/yard with the host, so Docker cannot see this computer's files and no workspace can start."
				: undefined}
			compose={extra === "old compose file"
				? { text: "New Docker Compose file: version 2, this computer was deployed from version 1. Redeploy it with the new runner-compose.yml (Update only replaces the runner inside the container)", href: "https://api.example.com/runner-compose.yml" }
				: undefined}
			hosting={extra === "hosting" || extra === "hosting only" ? "apps.northport.dev" : undefined}
			hostingOnly={extra === "hosting only"}
			edge={extra === "edge"}
			vaultProblem={extra === "vault problem" ? "northport-02 could not share the key: vault_missing: This computer has no vault access (vlt_k3f92mdxq8)." : undefined}
		>
			{#snippet trailing()}
				{#if trailingKind === "buttons"}
					<Button variant="primary" size="sm">Update</Button><Button variant="ghost" size="sm">Settings</Button>
				{:else if trailingKind === "menu"}
					<IconButton label="Computer actions" variant="bare"><Icon name="ellipsis" size={15} /></IconButton>
				{:else if trailingKind === "remove"}
					<Button size="sm" variant="secondary">Remove</Button>
				{/if}
			{/snippet}
		</RunnerRow>
	</div>
{:else if kind === "OfflineBanner"}
	<div class="w-full">
		<OfflineBanner {runnerName} lastSynced={lastSynced || undefined} storage={storage === "unknown" ? undefined : storage === "yes"} />
	</div>
{:else if kind === "RunnerBusyList"}
	<div class="w-[420px] max-w-full self-start rounded-(--r-3) bg-(--panel) p-[12px]">
		<RunnerBusyList
			rows={[
				{ title: "Bulk select in the asset library", what: "Agent turn", since: "for 4 min" },
				{ title: "Asset library, workspace chat", what: "Agent turn", since: "just started" },
				{ title: "Billing portal", what: "Terminal", since: "for 1 h 12 min" },
				{ title: "Bulk select in the asset library", what: "Background work", since: "for 20 min" },
			]}
			{hidden}
		/>
	</div>
{:else if kind === "RunnerDeviceChange"}
	<div class="flex max-w-[620px] flex-col gap-[12px]">
		<RunnerDeviceChange
			runner="northport-gpu-01"
			pinned={hasPinned ? { hostname: "gpu-box", os: "linux" } : null}
			incoming={{ hostname: "unknown-laptop", os: "darwin", ip: hasPinned ? "203.0.113.7" : null, since: "4m ago" }}
			{waiting}
			busy={busy === "none" ? undefined : (busy as "approve")}
			onapprove={() => {}}
			onreject={() => {}}
		/>
	</div>
{:else if kind === "RunnerVaultApproval"}
	<div class="flex max-w-[620px] flex-col gap-[12px]">
		<RunnerVaultApproval runner="northport-02" hostname="build-box" fingerprint="k3f9-2mdx-q8vt-0hra-p5nc" {online} busy={busy === "approve"} {highlight} onapprove={() => {}} />
	</div>
{:else}
	<Button variant="secondary" size="sm" onclick={() => (shown = true)}>Update the computer</Button>
	{#if shown && updateVariant === "busy"}
		<RunnerUpdateDialog
			runner="northport-gpu-01"
			rows={[
				{ title: "Bulk select in the asset library", what: "Agent turn", since: "for 4 min", href: "#RunnerUpdateDialog" },
				{ title: "Billing portal", what: "Terminal", since: "for 1 h 12 min" },
			]}
			hidden={1}
			turns
			onidle={() => (shown = false)}
			onforce={() => (shown = false)}
			oncancel={() => (shown = false)}
		/>
	{:else if shown}
		<RunnerUpdateDialog runner="old-nuc" version="0.26.0" rows={[]} listed={false} whenIdle={false} onidle={() => (shown = false)} onforce={() => (shown = false)} oncancel={() => (shown = false)} />
	{/if}
{/if}
