<script lang="ts">
	/* Processes: what runs inside the workspace's container or one project's, with a way to stop a process. */
	import { untrack } from "svelte";
	import { Banner, Button, ConfirmDialog, EmptyState, ProcessTable, Select, SettingsSection, Spinner } from "@yard/shared/ui";
	import type { ProcessesState } from "./processes.svelte.ts";

	interface Props {
		processes: ProcessesState;
	}

	let { processes }: Props = $props();

	$effect(() => untrack(() => processes.watch()));

	const list = $derived(processes.list);
</script>

<SettingsSection title="Running processes" description="Everything running inside a container of this workspace. Killing a process stops it at once; an agent that was using it sees it end.">
	{#snippet aside()}
		{#if processes.allowed && processes.live}
			<Button variant="ghost" size="sm" loading={processes.loading} onclick={() => processes.load()}>Refresh</Button>
		{/if}
	{/snippet}

	{#if !processes.allowed}
		<EmptyState title="Not available to viewers"><span data-processes-denied>Seeing and stopping processes needs edit access to this workspace.</span></EmptyState>
	{:else if !processes.live}
		<Banner tone="amber">The computer is offline, so its processes cannot be listed.</Banner>
	{:else}
		<div data-process-target role="group" aria-label="Container">
			<Select label="Container" full value={processes.container} options={processes.targets} onchange={(value) => processes.pick(value)} />
		</div>
		{#if processes.error && !list}
			<Banner tone="red">{processes.error}</Banner>
		{:else if !list}
			<div class="flex justify-center py-[24px]"><Spinner size={14} /></div>
		{:else if !list.supported}
			<EmptyState title="Processes are not listed here">
				<span data-processes-unsupported>This machine runs the project straight on itself, without a container around it (direct mode), so the project's processes cannot be told apart from the rest of the machine's.</span>
			</EmptyState>
		{:else if list.processes.length === 0}
			<EmptyState><span data-processes-empty>Nothing is running in {processes.targetName === "Workspace" ? "the workspace's container" : `"${processes.targetName}"`}.</span></EmptyState>
		{:else}
			<div data-processes={processes.container || "workspace"} data-process-count={list.processes.length}>
				<ProcessTable processes={processes.rows} busy={processes.killing} onkill={(process) => (processes.doomed = process)} />
			</div>
		{/if}
	{/if}
</SettingsSection>

<SettingsSection title="Stop all containers" description="Stops the workspace's container and every project's, with the agents, terminals and processes in them. Nothing on disk is touched, and each container starts again the next time it is used.">
	{#snippet aside()}
		<Button variant="secondary" size="sm" disabled={!processes.canStopAll} loading={processes.stoppingAll} onclick={() => (processes.stopAllAsked = true)}><span data-stop-all>Stop all</span></Button>
	{/snippet}
	{#if !processes.canStopAll}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{processes.live ? "Workspace owners can do this." : "The computer is offline."}</p>
	{/if}
</SettingsSection>

{#if processes.stopAllAsked}
	<ConfirmDialog
		title="Stop all containers of this workspace?"
		body="Running agents are stopped, open terminals end, and every process in these containers is ended. Files are not affected; a container starts again when it is next used."
		confirmLabel="Stop all"
		tone="danger"
		busy={processes.stoppingAll}
		onconfirm={() => processes.stopAll()}
		oncancel={() => (processes.stopAllAsked = false)}
	/>
{/if}

{#if processes.doomed}
	{@const target = processes.doomed}
	<ConfirmDialog
		title={`Kill process ${target.pid}?`}
		body={`${target.command}\n\nIt is stopped at once (SIGKILL) and cannot save what it was doing.`}
		confirmLabel="Kill process"
		tone="danger"
		busy={processes.killing !== null}
		onconfirm={() => processes.kill()}
		oncancel={() => (processes.doomed = null)}
	/>
{/if}
