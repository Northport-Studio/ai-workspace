<script lang="ts">
	import { Button, Status } from "@yard/shared/ui";
	import DirectWarning from "./DirectWarning.svelte";
	import type { RunMode, Task } from "@yard/shared/desktop";

	interface Props {
		mode: RunMode;
		platform: string;
		task: Task | null;
		/** The computer's problem is the container engine: offered as the way around it. */
		engineProblem: boolean;
		onmode: (mode: RunMode) => void;
		/** Inside a settings section, which already names it: no card, no title of its own. */
		plain?: boolean;
	}
	let { mode, platform, task, engineProblem, onmode, plain = false }: Props = $props();
	let open = $state(false);
	let confirmed = $state(false);
	const other: RunMode = $derived(mode === "docker" ? "direct" : "docker");
	const switching = $derived(task?.kind === "mode" && task.running);
	const failed = $derived(task?.kind === "mode" && task.ok === false);
	const reason = $derived(failed ? ([...task!.events].reverse().find((e) => e.type === "detail") as { text: string } | undefined)?.text : undefined);
	const engine = $derived(platform === "win32" ? "Docker Desktop and WSL 2" : "Docker");

	function start() {
		onmode(other);
		open = false;
		confirmed = false;
	}
</script>

<section class="flex flex-col gap-3 {plain ? '' : 'rounded-xl border border-line bg-(--panel) p-4'}" data-mode-card={mode}>
	<div class="flex flex-wrap items-center gap-3">
		<div class="min-w-0 flex-1">
			{#if !plain}<h2 class="m-0 text-(length:--text-md)/(--lh) font-semibold">How workspaces run here</h2>{/if}
			<p class="m-0 text-(length:--text-sm)/(--lh) {plain ? '' : 'text-(--text-2)'}">
				{#if mode === "docker"}
					With containers: each workspace has its own, kept apart from your files. Needs {engine} running.
				{:else}
					Without containers: workspaces run as programs on this computer, as your account. Apps agents start open on this screen.
				{/if}
			</p>
		</div>
		{#if switching}
			<Status label={task!.label} tone="info" spin />
		{:else if !open}
			<Button variant={engineProblem ? "primary" : "ghost"} size="sm" onclick={() => (open = true)}>{other === "direct" ? "Run without containers" : "Use containers"}</Button>
		{/if}
	</div>

	{#if engineProblem && mode === "docker" && !open && !switching}
		<p class="m-0 text-(length:--text-sm)/(--lh)">Don't want Docker on this computer? Workspaces can run without containers instead, with their apps on your own screen.</p>
	{/if}

	{#if failed}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-danger-text" data-mode-failed>Not switched{reason ? `: ${reason}` : "."}</p>
	{/if}

	{#if open}
		{#if other === "direct"}
			<DirectWarning {platform} {confirmed} onconfirm={(v: boolean) => (confirmed = v)} />
		{:else}
			<p class="m-0 text-(length:--text-sm)/(--lh)">Workspaces will run in containers again. {engine} must be installed and running; Yard prepares the workspace image the first time (about 4 GB).</p>
		{/if}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Workspaces running here must be stopped first. Their files stay where they are. Yard restarts in the background.</p>
		<div class="flex flex-wrap gap-2">
			<Button variant="primary" disabled={other === "direct" && !confirmed} onclick={start}>{other === "direct" ? "Switch to without containers" : "Switch to containers"}</Button>
			<Button variant="ghost" onclick={() => ((open = false), (confirmed = false))}>Cancel</Button>
		</div>
	{/if}
</section>
