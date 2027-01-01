<script lang="ts">
	import { scrollBehavior } from "#lib/motion.ts";
	/* Resources: what the containers use right now, where the disk goes, and the limits each container gets. */
	import { tick, untrack } from "svelte";
	import { Banner, Button, EmptyState, LimitField, Meter, SettingsSection, Sparkline, StackedBar, StatTile, UsageRow, type LimitPreset } from "@yard/shared/ui";
	import type { ProjectContext } from "#lib/project/project-context.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { bytes, cores, percent } from "./format.ts";
	import type { ResourcesState } from "./resources.svelte.ts";
	import type { RunnerSettings } from "./runner.svelte.ts";
	import type { RunnerQueueState } from "#lib/runners/load.svelte.ts";
	import { retryQueue } from "#lib/runners/update.ts";
	import RunnerQueueList from "#lib/runners/RunnerQueueList.svelte";

	interface Props {
		session: ProjectContext;
		resources: ResourcesState;
		runner: RunnerSettings;
		/** This workspace's agent turns on its runner. */
		queue?: RunnerQueueState | null;
		/** A project whose own limits to open and scroll to (from a chat's Resources button). */
		focusProject?: string | null;
	}

	let { session, resources, runner, queue = null, focusProject = null }: Props = $props();

	let projectsList = $state<HTMLElement | null>(null); // ui-state: the list's element
	/** The project scrolled to already: once per request, not again whenever the list changes. */
	let shown: string | null = null;
	// Asked for a project's own limits: once its row is there, it opens (owners) and comes into view.
	$effect(() => {
		const slug = focusProject;
		const listed = !!slug && resources.projects.some((project) => project.slug === slug);
		if (!slug || !listed || !projectsList || shown === slug) return;
		shown = slug;
		untrack(() => {
			if (session.isOwner && resources.editing !== slug) resources.editProject(slug);
			// After the opened form is drawn; at once, the dialog has only just opened.
			void tick().then(() => projectsList?.querySelector<HTMLElement>(`[data-project-limits="${CSS.escape(slug)}"]`)?.scrollIntoView({ block: "center" }));
		});
	});

	// Read while this tab is on screen; the model stops by itself when the window is hidden or the runner is away.
	$effect(() => untrack(() => resources.watch()));

	const usage = $derived(resources.usage);
	const kills = $derived(resources.kills);
	let limits = $state<HTMLElement | null>(null); // ui-state: the limits section's element
	/** From the kills tile to the memory limit, further down the tab. */
	function showLimits() {
		limits?.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
		limits?.querySelector<HTMLElement>("[data-limit-memory] button, [data-limit-memory] input")?.focus({ preventScroll: true });
	}
	const stale = $derived(resources.stale);
	const machine = $derived(runner.current?.capabilities ?? null);
	const maxCpus = $derived(machine?.cpus ?? 64);
	const maxGb = $derived(machine ? Math.max(1, Math.floor(machine.memBytes / 2 ** 30)) : 512);

	const CPU_PRESETS = $derived<LimitPreset[]>([{ value: null, label: "No limit" }, ...[1, 2, 4, 8, 16].filter((n) => n <= maxCpus).map((n) => ({ value: n, label: String(n) }))]);
	// A repository-wide type check needs about this much (docs/development.md → Memory a check needs): no preset offers less.
	const CHECK_NEEDS_GB = 4;
	const MEMORY_PRESETS = $derived<LimitPreset[]>([{ value: null, label: "No limit" }, ...[4, 8, 16, 32, 64].filter((n) => n >= CHECK_NEEDS_GB && n <= maxGb).map((n) => ({ value: n, label: `${n} GB` }))]);
	const memoryHint = $derived(
		[
			resources.memoryGb !== null && resources.memoryGb < CHECK_NEEDS_GB ? `Type checks of larger repositories need about ${CHECK_NEEDS_GB} GB.` : null,
			"A process that needs more is stopped by the kernel.",
			machine ? `This computer has ${bytes(machine.memBytes)}.` : null,
		]
			.filter(Boolean)
			.join(" "),
	);
	// `/dev/shm`: the default follows the memory limit; Chromium and parallel test runners want 1 GB or more.
	const SHM_PRESETS: LimitPreset[] = [{ value: null, label: "Default" }, ...[256, 512, 1024, 2048, 4096].map((n) => ({ value: n, label: n >= 1024 ? `${n / 1024} GB` : `${n} MB` }))];
	const shmHint = $derived(`Shared memory for browsers and test runners. Default: ${bytes(resources.shmEffectiveMb * 1024 ** 2)} (1 GB, at most half the memory limit). Under 512 MB, browser tests may crash.`);
	// What a check run may borrow: off, or a size above the memory limit.
	const CHECK_PRESETS = $derived<LimitPreset[]>([{ value: null, label: "Off" }, ...[4, 8, 16, 32, 64].filter((n) => n <= maxGb && n > (resources.memoryGb ?? Infinity)).map((n) => ({ value: n, label: `${n} GB` }))]);
</script>

<SettingsSection title="Usage" description="What this project's containers use right now, measured on the machine it runs on.">
	{#snippet aside()}
		{#if usage}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-usage-measured>{stale ? `Last measured ${relativeTime(usage.measuredAt)}` : usage.supported ? "Live" : "Disk only"}</span>{/if}
	{/snippet}

	{#if !resources.live}
		<Banner tone="amber">{session.ready ? "The computer is offline, so nothing can be measured. The numbers come back with it." : "The workspace is not set up yet, so there is nothing to measure."}{#if stale}&nbsp;What you see is the last reading.{/if}</Banner>
	{/if}
	{#if resources.error && !usage}<Banner tone="red">{resources.error}</Banner>{/if}

	{#if usage}
		<div data-usage={usage.supported ? "supported" : "unsupported"} data-stale={stale || undefined} class="flex min-w-0 flex-col gap-[10px]">
			{#if usage.supported}
				<div class="flex min-w-0 flex-col gap-[8px]">
					<StatTile label="CPU" value={resources.cpu.value} detail={resources.cpu.detail} {stale}>
						{#snippet trend()}<Sparkline points={resources.cpuHistory} label="CPU over the last two minutes" format={(value) => cores(Number(value.toFixed(1)))} width={54} {stale} />{/snippet}
					</StatTile>
					<StatTile label="Memory" value={resources.memory.value} detail={resources.memory.detail} {stale}>
						{#snippet trend()}<Sparkline points={resources.memoryHistory} label="Memory over the last two minutes" format={bytes} width={54} {stale} />{/snippet}
					</StatTile>
					<StatTile label="Network" value={resources.network.value} detail={resources.network.detail} {stale} />
					<StatTile label="Storage" value={bytes(usage.disk.totalBytes)} detail="reported, not limited" {stale} />
				</div>
				<div data-usage-kills={kills.count}>
					<StatTile label="Memory kills (24 h)" value={String(kills.count)} detail={kills.last ? `Last: ${kills.last.command ?? "a process outside a command"} in ${kills.last.box}, ${relativeTime(kills.last.at)}` : "No command was stopped for memory"} {stale}>
						{#if kills.count > 0 && session.isOwner}
							<button type="button" class="min-h-6 cursor-pointer self-start border-0 bg-transparent p-0 text-(length:--text-sm)/(--lh) text-accent-text underline underline-offset-2" data-kills-limit onclick={showLimits}>Raise the memory limit</button>
						{/if}
					</StatTile>
				</div>
				{#each usage.gpu as gpu (gpu.name)}
					<div data-usage-gpu>
						<StatTile label={`GPU (${gpu.name.replace(/^NVIDIA\s+(GeForce\s+)?/i, "")})`} value={percent(gpu.utilPercent)} detail={`${bytes(gpu.memUsedBytes)} of ${bytes(gpu.memTotalBytes)} video memory`} {stale}>
							<Meter label="GPU memory" value={gpu.memTotalBytes ? gpu.memUsedBytes / gpu.memTotalBytes : null} {stale} />
						</StatTile>
					</div>
				{/each}
				<div class="flex min-w-0 flex-col gap-[6px]" data-usage-boxes>
					{#each resources.boxes as box (box.key)}
						<div data-usage-box={box.key || "workspace"}>
							<UsageRow name={box.name} kind={box.kind} running={box.running} cpu={box.cpu} cpuText={box.cpuText} memory={box.memory} memoryText={box.memoryText} network={box.network} processes={box.processes} peak={box.peak} kills={box.kills} {stale} />
						</div>
					{/each}
				</div>
			{:else}
				<EmptyState title="CPU, memory and network are not measured here">
					<span data-usage-unsupported>This machine runs the project straight on itself, without a container around it (direct mode). Yard can only measure and cap work inside a container, so there is nothing to show here. Storage is still reported below.</span>
				</EmptyState>
			{/if}
		</div>
	{:else if resources.loading}
		<div class="flex min-w-0 flex-col gap-[8px]">
			{#each { length: 4 }, i (i)}<div class="h-[78px] rounded-(--r-3) border border-line bg-(--panel)" aria-hidden="true"></div>{/each}
		</div>
	{/if}
</SettingsSection>

{#if usage}
	<SettingsSection title="Storage" description="Where this project's disk space goes. Storage is reported, not limited: it cannot be capped yet.">
		{#snippet aside()}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-storage-total>{bytes(usage.disk.totalBytes)}</span>{/snippet}
		<div data-storage>
			<StackedBar label="Storage by owner" segments={resources.storage} {stale} />
		</div>
	</SettingsSection>
{/if}

<SettingsSection
	title="Limits"
	description="Each container of this workspace gets at most this much; work beyond it slows down or is stopped by the kernel, the rest of the machine is unaffected. Containers restart to apply it."
>
	<div class="flex min-w-0 flex-col gap-[12px] rounded-(--r-3) border border-line px-[12px] py-[12px]" data-limits bind:this={limits}>
		<LimitField label="CPU" unit="cores" step={0.5} min={0.5} max={maxCpus} value={resources.cpus} presets={CPU_PRESETS} hint={machine ? `Beyond its share a container is slowed down, not stopped. This computer has ${cores(machine.cpus)}.` : "Beyond its share a container is slowed down, not stopped."} disabled={!resources.canLimit} onchange={(value) => (resources.cpus = value)} />
		<div data-limit-memory>
		<LimitField label="Memory" unit="GB" step={0.5} min={0.5} max={maxGb} value={resources.memoryGb} presets={MEMORY_PRESETS} hint={memoryHint} disabled={!resources.canLimit} onchange={(value) => (resources.memoryGb = value)} />
		</div>
		<div data-limit-check>
			<LimitField
				label="Check run limit"
				unit="GB"
				step={0.5}
				min={resources.memoryGb ?? 0.5}
				max={maxGb}
				value={resources.checkDraftGb}
				presets={CHECK_PRESETS}
				hint={resources.memoryGb === null ? "Only with a memory limit: without one, check runs use what the computer has." : "“yard run --memory -- <command>” in a container raises its limit to this while the command runs, when the computer has the memory to spare. The container does not restart."}
				disabled={!resources.canLimit || resources.memoryGb === null}
				onchange={(value) => (resources.checkGb = value)}
			/>
		</div>
		<div data-limit-shm>
			<LimitField label="/dev/shm" unit="MB" step={64} min={64} max={16384} value={resources.shmMb} emptyLabel="Default" presets={SHM_PRESETS} hint={shmHint} disabled={!resources.canLimit} onchange={(value) => (resources.shmMb = value)} />
		</div>
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-limits-note>
			Storage cannot be capped yet: it is reported above, not limited. The GPU is all or nothing: a container gets the whole GPU or none of it. Each machine's GPU and disk are in the org's <a class="p-link" href={`/${session.orgSlug}/settings/machines`}>Machines settings</a>.
			{#if !session.isOwner}Organization owners and admins set limits.{:else if !resources.live}Limits can be changed when the computer is online.{:else if usage && !usage.supported}This machine runs projects without containers (direct mode), so limits have no effect on it.{/if}
		</p>
		{#if resources.limitsError}<Banner tone="red">{resources.limitsError}</Banner>{/if}
		{#if session.isOwner}
			<div class="flex items-center justify-end gap-[8px]">
				{#if resources.limitsDirty}<Button variant="ghost" size="sm" disabled={resources.savingLimits} onclick={() => resources.resetLimits()}>Reset</Button>{/if}
				<Button variant="secondary" size="sm" disabled={!resources.limitsDirty || !resources.canLimit} loading={resources.savingLimits} onclick={() => resources.saveLimits()}>Apply limits</Button>
			</div>
		{/if}
	</div>
</SettingsSection>

{#if resources.projects.length}
	<SettingsSection title="Projects" description="What each project's container gets: the workspace's limits above, or its own where a project needs more (or less). A project's container restarts to apply it.">
		<div class="flex min-w-0 flex-col divide-y divide-line rounded-(--r-3) border border-line" data-projects-limits bind:this={projectsList}>
			{#each resources.projects as project (project.id)}
				<div class="flex min-w-0 flex-col gap-[10px] px-[12px] py-[10px]" data-project-limits={project.slug} data-overridden={project.overridden || undefined}>
					<div class="flex min-w-0 items-center gap-[8px]">
						<div class="flex min-w-0 flex-1 flex-col gap-[2px]">
							<span class="truncate text-(length:--text-md)/(--lh) text-fg">{project.title}</span>
							<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{project.text} ({project.overridden ? "its own" : "the workspace's"})</span>
						</div>
						{#if session.isOwner && resources.editing !== project.slug}
							<Button variant="ghost" size="sm" disabled={!resources.live} onclick={() => resources.editProject(project.slug)}>{project.overridden ? "Change" : "Override"}</Button>
						{/if}
					</div>
					{#if resources.editing === project.slug}
						<div class="flex min-w-0 flex-col gap-[12px]" data-project-limits-form>
							<LimitField label="CPU" unit="cores" step={0.5} min={0.5} max={maxCpus} value={resources.projectDraft.cpus} emptyLabel="Workspace's" presets={CPU_PRESETS.map((preset) => (preset.value === null ? { ...preset, label: "Workspace's" } : preset))} disabled={resources.savingProject} onchange={(value) => (resources.projectDraft = { ...resources.projectDraft, cpus: value })} />
							<LimitField label="Memory" unit="GB" step={0.5} min={0.5} max={maxGb} value={resources.projectDraft.memoryGb} emptyLabel="Workspace's" presets={MEMORY_PRESETS.map((preset) => (preset.value === null ? { ...preset, label: "Workspace's" } : preset))} disabled={resources.savingProject} onchange={(value) => (resources.projectDraft = { ...resources.projectDraft, memoryGb: value })} />
							<LimitField label="/dev/shm" unit="MB" step={64} min={64} max={16384} value={resources.projectDraft.shmMb} emptyLabel="Workspace's" presets={SHM_PRESETS.map((preset) => (preset.value === null ? { ...preset, label: "Workspace's" } : preset))} disabled={resources.savingProject} onchange={(value) => (resources.projectDraft = { ...resources.projectDraft, shmMb: value })} />
							{#if resources.projectError}<Banner tone="red">{resources.projectError}</Banner>{/if}
							<div class="flex flex-wrap items-center justify-end gap-[8px]">
								<Button variant="ghost" size="sm" disabled={resources.savingProject} onclick={() => resources.editProject(null)}>Cancel</Button>
								{#if project.overridden}<Button variant="ghost" size="sm" disabled={resources.savingProject || !resources.live} onclick={() => resources.saveProject(true)}>Use the workspace's</Button>{/if}
								<Button variant="secondary" size="sm" disabled={!resources.live} loading={resources.savingProject} onclick={() => resources.saveProject()}>Apply to this project</Button>
							</div>
						</div>
					{/if}
				</div>
			{/each}
		</div>
	</SettingsSection>
{/if}

{#if queue}
	<SettingsSection title="Agent queue" description="This workspace's agent turns on its computer: running, waiting for a slot or for the computer's load, waiting for an account's AI usage, or failed. The computer's admins set when turns wait.">
		<RunnerQueueList queue={queue.queue} loading={queue.loading} error={queue.error} retrying={queue.retrying} onrefresh={() => void queue?.load()} onretryall={session.canEdit ? () => void retryQueue(queue) : undefined} />
	</SettingsSection>
{/if}
