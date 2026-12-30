<script lang="ts">
	/* A runner at a glance: its status, what runs and waits, its machine's load, its version, and removing it. */
	import { Banner, Button, Meter, SettingRow, SettingsSection, StatTile, Toggle } from "@yard/shared/ui";
	import { DEFAULT_AGENT_CONCURRENCY, runnerSpec, runnerToolProblems } from "#lib/format/runners.ts";
	import type { Runner } from "#lib/state/runners.svelte.ts";
	import type { RunnerQueue } from "../load.svelte.ts";
	import { diskUse, loadUse } from "./glance.ts";

	interface Props {
		runner: Runner;
		/** Null while it loads, and on someone else's personal runner (nobody else may read its queue). */
		queue: RunnerQueue | null;
		/** May change it. Without, the tab is read only: no switches, no version actions, no Remove. */
		canManage: boolean;
		/** "Update available: 0.14.2 to 0.15.0", "Updating to …"; null when it is current. */
		updateNotice?: string | null;
		/** "Update now" is offered (an online runner behind the newest build). */
		canUpdate?: boolean;
		updateBusy?: boolean;
		/** It cannot update itself (a Windows build before 0.50.2, a checkout): what to run on its machine instead. */
		manualUpdate?: { text: string; command: string } | null;
		oncopy?: (text: string) => void;
		onupdate?: () => void;
		/** "Cancel update", while an update waits for the runner to be idle. */
		oncancelupdate?: () => void;
		accessBusy?: boolean;
		onotherscanedit?: (value: boolean) => void;

		onremove?: () => void;
		/** "in the queue": opens the Queue tab. */
		onqueue?: () => void;
	}

	let { runner, queue, canManage, updateNotice = null, canUpdate = false, updateBusy = false, manualUpdate = null, oncopy, onupdate, oncancelupdate, accessBusy = false, onotherscanedit, onremove, onqueue }: Props = $props();

	const host = $derived(queue?.host ?? null);
	const limit = $derived(runner.agentConcurrency ?? DEFAULT_AGENT_CONCURRENCY);
	const waiting = $derived(host?.queueLength ?? queue?.counts.queued ?? 0);
	const maxApps = $derived(runner.capabilities?.hosting?.maxApps ?? null);
	const cpu = $derived(loadUse(host?.cpuPercent, runner.load.cpuThreshold));
	const memory = $derived(loadUse(host?.memPercent, runner.load.memoryThreshold));
	const disk = $derived(diskUse(host));
	const toolProblems = $derived(runnerToolProblems(runner.capabilities));
	const verifiedDomain = $derived(runner.hosting.domainStatus === "verified" ? runner.hosting.domain : null);
</script>

<SettingsSection title="General" description="What this computer is and how it is doing right now.">
	<SettingRow label="Status" description={runnerSpec(runner)} value={runner.online ? "Online" : "Offline"} />
	{#if runner.capabilities?.dataDirProblem}
		<div data-runner-settings-problem><Banner tone="red">{runner.capabilities.dataDirProblem}</Banner></div>
	{/if}
	{#if toolProblems.length}
		<div class="flex min-w-0 flex-col gap-[10px] rounded-(--r-3) border border-line bg-(--panel) px-4 py-3" data-runner-tools>
			<p class="m-0 text-(length:--text-sm)/(--lh) font-medium text-fg">Missing on this machine</p>
			{#each toolProblems as problem (problem.text)}
				<div class="flex min-w-0 flex-col gap-[6px]" data-runner-tool-problem>
					<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{problem.text}. On the machine, run (then yard runner service restart):</p>
					<div class="flex min-w-0 items-center gap-[8px]">
						<code class="min-w-0 flex-1 overflow-x-auto whitespace-pre rounded-(--r-2) bg-(--hover) px-[10px] py-[6px] font-mono text-(length:--text-sm)/(--lh) text-fg">{problem.command}</code>
						{#if oncopy}<Button variant="secondary" size="sm" onclick={() => oncopy(problem.command)}>Copy</Button>{/if}
					</div>
				</div>
			{/each}
		</div>
	{/if}
	<div class="grid grid-cols-3 gap-[8px] max-sm:grid-cols-1" data-runner-glance>
		<StatTile label="Agents" value={host ? `${host.runningTurns} of ${limit}` : `– of ${limit}`} detail={host ? "running now" : runner.online ? "not reported yet" : "not reported while it is offline"} stale={!host} />
		<StatTile label="Waiting" value={String(waiting)} stale={!queue}>
			{#if onqueue}
				<button type="button" class="w-fit cursor-pointer border-0 bg-transparent p-0 text-left text-(length:--text-sm)/(--lh) underline-offset-2 hover:underline {waiting > 0 ? 'text-accent-text' : 'text-(--text-2)'}" onclick={onqueue}>in the queue</button>
			{:else}
				<span class="text-(length:--text-sm)/(--lh) {waiting > 0 ? 'text-accent-text' : 'text-(--text-2)'}">in the queue</span>
			{/if}
		</StatTile>
		{#if runner.hosting.enabled}
			<StatTile label="Apps" value={queue ? (maxApps !== null ? `${queue.hostedApps} of ${maxApps}` : String(queue.hostedApps)) : "–"} detail="hosted here" stale={!queue} />
		{:else}
			<StatTile label="Apps" value="Off" detail="hosting is off" stale />
		{/if}
	</div>
	{#if canManage}
		<div class="flex flex-col gap-[12px] rounded-(--r-3) border border-line bg-(--panel) px-4 py-3" data-runner-meters>
			{#each [{ label: "CPU", use: cpu, stale: !host }, { label: "Memory", use: memory, stale: !host }, ...(disk ? [{ label: "Disk", use: disk, stale: false }] : [])] as m (m.label)}
				<div class="flex min-w-0 flex-col gap-[6px]">
					<div class="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 text-(length:--text-sm)/(--lh)">
						<span class="font-medium text-fg">{m.label}</span>
						<span class="text-(--text-2)">{m.use.text}</span>
					</div>
					<Meter label={m.label} value={m.use.value} stale={m.stale} />
				</div>
			{/each}
		</div>
	{/if}
	{#if !canManage}
		<SettingRow label="Agents at once" description={runner.kind === "personal" ? "Set by its owner." : "Set by an admin."} value={String(limit)} />
		<SettingRow label="Hosting" description={runner.hosting.enabled ? (verifiedDomain ? `Apps under ${verifiedDomain}.` : "No verified domain yet.") : "This computer does not host apps."} value={runner.hosting.enabled ? "On" : "Off"} />
	{:else if runner.kind === "personal"}
		<SettingRow label="Let others edit" description="Off: everyone else can only view the workspaces on this computer, even organization admins. On: they can edit them, but never manage them. Agents and terminals they start run on your machine.">
			<Toggle checked={runner.othersCanEdit} label="Let others edit workspaces on this computer" disabled={accessBusy} onchange={(v) => onotherscanedit?.(v)} />
		</SettingRow>
	{/if}
	<!-- Remote runs (docs/runner.md → Remote runs): it takes them from exactly the workspaces that allow it. -->
	<SettingRow label="Remote runs" description={runner.capabilities?.driver === "process" ? "From the workspaces that allow it (their settings → Computers, or Connect on a Needs card). This computer is in direct mode: those commands run as this machine's account, with its files, screen and network in reach." : "From the workspaces that allow it (their settings → Computers, or Connect on a Needs card). Each run gets a box of its own, with no workspace's files."} value={runner.capabilities?.remoteRuns ? "Allowed per workspace" : "Update to take them"} />
</SettingsSection>

{#if canManage}
	<SettingsSection title="Version">
		<SettingRow
			label={runner.version ? `Yard ${runner.version}` : "Yard"}
			description={runner.updatePending ? "Updates once nothing runs on it." : updateNotice ?? (runner.version ? "Up to date." : "It says its version once it has connected.")}
		>
			{#if runner.updatePending && oncancelupdate}
				<span data-runner-update><Button variant="ghost" size="sm" onclick={oncancelupdate}>Cancel update</Button></span>
			{:else if canUpdate && onupdate}
				<span data-runner-update><Button variant="primary" size="sm" loading={updateBusy} onclick={onupdate}>Update now</Button></span>
			{/if}
		</SettingRow>
		{#if manualUpdate}
			<div class="flex min-w-0 flex-col gap-[8px] rounded-(--r-3) border border-line bg-(--panel) px-4 py-3" data-runner-manual-update>
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{manualUpdate.text}</p>
				<div class="flex min-w-0 items-center gap-[8px]">
					<code class="min-w-0 flex-1 overflow-x-auto whitespace-pre rounded-(--r-2) bg-(--hover) px-[10px] py-[6px] font-mono text-(length:--text-sm)/(--lh) text-fg">{manualUpdate.command}</code>
					{#if oncopy}<Button variant="secondary" size="sm" onclick={() => oncopy(manualUpdate.command)}>Copy</Button>{/if}
				</div>
			</div>
		{/if}
	</SettingsSection>

	<SettingsSection title="Remove computer">
		<SettingRow
			label="Remove computer"
			description="Disconnects the machine and revokes its token. Files on the machine are not deleted.{runner.workspaceCount > 0 ? ' Workspaces on it have to move to another computer first.' : ''}"
			tone="danger"
		>
			<Button variant="ghost" size="sm" class="text-danger-text" onclick={onremove}>Remove</Button>
		</SettingRow>
	</SettingsSection>
{/if}
