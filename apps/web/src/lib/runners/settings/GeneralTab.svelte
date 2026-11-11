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
		/** "Take remote runs from projects" is being changed. */
		remoteBusy?: boolean;
		onremoteruns?: (value: boolean) => void;
		onremove?: () => void;
		/** "in the queue": opens the Queue tab. */
		onqueue?: () => void;
	}

	let { runner, queue, canManage, updateNotice = null, canUpdate = false, updateBusy = false, manualUpdate = null, oncopy, onupdate, oncancelupdate, accessBusy = false, onotherscanedit, remoteBusy = false, onremoteruns, onremove, onqueue }: Props = $props();
	const direct = $derived(runner.capabilities?.driver === "process");
	const REMOTE_TEXT = "Projects of the organization's other workspaces may run their checks here (yard remote run): their worktrees are copied here for each run, and what the command writes comes back to them.";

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

<SettingsSection title="General" description="What this runner is and how it is doing right now.">
	<SettingRow label="Status" description={runnerSpec(runner)} value={runner.online ? "Online" : "Offline"} />
	{#if runner.capabilities?.dataDirProblem}
		<div data-runner-settings-problem><Banner tone="red">{runner.capabilities.dataDirProblem}</Banner></div>
	{/if}
	{#if toolProblems.length}
		<div class="flex min-w-0 flex-col gap-[10px] rounded-panel border border-line bg-surface px-4 py-3" data-runner-tools>
			<p class="m-0 text-small font-medium text-fg">Missing on this machine</p>
			{#each toolProblems as problem (problem.text)}
				<div class="flex min-w-0 flex-col gap-[6px]" data-runner-tool-problem>
					<p class="m-0 text-small text-fg-muted">{problem.text}. On the machine, run (then yard runner service restart):</p>
					<div class="flex min-w-0 items-center gap-[8px]">
						<code class="min-w-0 flex-1 overflow-x-auto whitespace-pre rounded-control bg-surface-hover px-[10px] py-[6px] font-mono text-small text-fg">{problem.command}</code>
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
				<button type="button" class="w-fit cursor-pointer border-0 bg-transparent p-0 text-left text-small underline-offset-2 hover:underline {waiting > 0 ? 'text-accent-text' : 'text-fg-muted'}" onclick={onqueue}>in the queue</button>
			{:else}
				<span class="text-small {waiting > 0 ? 'text-accent-text' : 'text-fg-muted'}">in the queue</span>
			{/if}
		</StatTile>
		{#if runner.hosting.enabled}
			<StatTile label="Apps" value={queue ? (maxApps !== null ? `${queue.hostedApps} of ${maxApps}` : String(queue.hostedApps)) : "–"} detail="hosted here" stale={!queue} />
		{:else}
			<StatTile label="Apps" value="Off" detail="hosting is off" stale />
		{/if}
	</div>
	{#if canManage}
		<div class="flex flex-col gap-[12px] rounded-panel border border-line bg-surface px-4 py-3" data-runner-meters>
			{#each [{ label: "CPU", use: cpu, stale: !host }, { label: "Memory", use: memory, stale: !host }, ...(disk ? [{ label: "Disk", use: disk, stale: false }] : [])] as m (m.label)}
				<div class="flex min-w-0 flex-col gap-[6px]">
					<div class="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 text-small">
						<span class="font-medium text-fg">{m.label}</span>
						<span class="text-fg-muted">{m.use.text}</span>
					</div>
					<Meter label={m.label} value={m.use.value} stale={m.stale} />
				</div>
			{/each}
		</div>
	{/if}
	{#if !canManage}
		<SettingRow label="Agents at once" description={runner.kind === "personal" ? "Set by its owner." : "Set by an admin."} value={String(limit)} />
		<SettingRow label="Hosting" description={runner.hosting.enabled ? (verifiedDomain ? `Apps under ${verifiedDomain}.` : "No verified domain yet.") : "This runner does not host apps."} value={runner.hosting.enabled ? "On" : "Off"} />
	{:else if runner.kind === "personal"}
		<SettingRow label="Let others edit" description="Off: everyone else can only view the workspaces on this runner, even organization admins. On: they can edit them, but never manage them. Agents and terminals they start run on your machine.">
			<Toggle checked={runner.othersCanEdit} label="Let others edit workspaces on this runner" disabled={accessBusy} onchange={(v) => onotherscanedit?.(v)} />
		</SettingRow>
	{/if}
	{#if runner.kind === "org" || runner.kind === "personal"}
		<!-- Remote runs (docs/runner.md → Remote runs): off until whoever manages the runner turns it on. -->
		<span class="contents" data-runner-remote-runs={runner.acceptsRemoteRuns ? "on" : "off"}>
			{#if canManage}
				<SettingRow label="Take remote runs from projects" description={direct ? `${REMOTE_TEXT} This runner is in direct mode: those commands run as this machine's account, with its files, screen and network in reach.` : `${REMOTE_TEXT} Each run gets a box of its own, with no workspace's files.`}>
					<Toggle checked={runner.acceptsRemoteRuns} label="Take remote runs from projects" disabled={remoteBusy || !runner.capabilities?.remoteRuns} onchange={(v) => onremoteruns?.(v)} />
				</SettingRow>
				{#if !runner.capabilities?.remoteRuns && runner.online}<p class="m-0 text-small text-fg-muted">Update this runner to take remote runs.</p>{/if}
			{:else}
				<SettingRow label="Remote runs" description="Whether projects of other workspaces may run their checks here." value={runner.acceptsRemoteRuns ? "On" : "Off"} />
			{/if}
		</span>
	{/if}
</SettingsSection>

{#if canManage}
	<SettingsSection title="Version">
		<SettingRow
			label={runner.version ? `Yard runner ${runner.version}` : "Yard runner"}
			description={runner.updatePending ? "Updates once nothing runs on it." : updateNotice ?? (runner.version ? "Up to date." : "It says its version once it has connected.")}
		>
			{#if runner.updatePending && oncancelupdate}
				<span data-runner-update><Button variant="ghost" size="sm" onclick={oncancelupdate}>Cancel update</Button></span>
			{:else if canUpdate && onupdate}
				<span data-runner-update><Button variant="primary" size="sm" loading={updateBusy} onclick={onupdate}>Update now</Button></span>
			{/if}
		</SettingRow>
		{#if manualUpdate}
			<div class="flex min-w-0 flex-col gap-[8px] rounded-panel border border-line bg-surface px-4 py-3" data-runner-manual-update>
				<p class="m-0 text-small text-fg-muted">{manualUpdate.text}</p>
				<div class="flex min-w-0 items-center gap-[8px]">
					<code class="min-w-0 flex-1 overflow-x-auto whitespace-pre rounded-control bg-surface-hover px-[10px] py-[6px] font-mono text-small text-fg">{manualUpdate.command}</code>
					{#if oncopy}<Button variant="secondary" size="sm" onclick={() => oncopy(manualUpdate.command)}>Copy</Button>{/if}
				</div>
			</div>
		{/if}
	</SettingsSection>

	<SettingsSection title="Remove runner">
		<SettingRow
			label="Remove runner"
			description="Disconnects the machine and revokes its token. Files on the machine are not deleted.{runner.workspaceCount > 0 ? ' Workspaces on it have to move to another runner first.' : ''}"
			tone="danger"
		>
			<Button variant="ghost" size="sm" class="text-danger-text" onclick={onremove}>Remove</Button>
		</SettingRow>
	</SettingsSection>
{/if}
