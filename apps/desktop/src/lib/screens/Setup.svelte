<script lang="ts">
	import { Banner, Button, Status, TextField } from "@yard/shared/ui";
	import CheckList from "./CheckList.svelte";
	import type { CheckResult, Task } from "../types.ts";

	interface Props {
		checks: CheckResult[] | null;
		task: Task | null;
		dataDir: string;
		platform: string;
		/** A runner the CLI installed here already: offered to be managed rather than a second one. */
		existing: { dataDir: string }[];
		ready: boolean;
		oninstall: (dep: string) => void;
		oncheck: () => void;
		oncontinue: (dataDir: string) => void;
		onadopt: (dataDir: string) => void;
	}
	let { checks, task, dataDir, platform, existing, ready, oninstall, oncheck, oncontinue, onadopt }: Props = $props();
	let folder = $state("");
	const chosen = $derived(folder.trim() || dataDir);
	const steps = ["Sign in", "Get this computer ready", "Choose a folder", "Connect"];
	const current = $derived(task?.kind === "setup" ? 3 : ready ? 2 : 1);
	const guide = $derived(`https://useyard.app/docs/install/desktop#${platform === "win32" ? "windows" : platform === "darwin" ? "mac" : "linux"}`);
	const setupLine = $derived(task?.kind === "setup" ? [...task.events].reverse().find((e) => e.type === "step") : undefined);
</script>

<section class="mx-auto flex w-full max-w-3xl flex-col gap-4 py-6" data-screen="setup">
	<ol class="m-0 flex list-none flex-wrap gap-2 p-0 text-small text-fg-muted" aria-label="Setup steps">
		{#each steps as s, i (s)}
			<li class={i === current ? "font-semibold text-fg" : ""} aria-current={i === current ? "step" : undefined}>{i > 0 ? "· " : ""}{s}</li>
		{/each}
	</ol>
	<div>
		<h1 class="m-0 text-h2 font-bold">Getting this computer ready</h1>
		<p class="m-0 mt-1 text-fg-muted">Yard checks what it needs and installs what is missing when you say so. You can keep using your computer; this takes a few minutes the first time.</p>
	</div>

	{#if existing.length}
		<Banner tone="info">
			Yard already runs on this computer (in {existing[0]!.dataDir}).
			{#snippet action()}<Button size="sm" onclick={() => onadopt(existing[0]!.dataDir)}>Manage it here</Button>{/snippet}
		</Banner>
	{/if}

	{#if checks}
		<CheckList {checks} {task} {oninstall} />
	{:else}
		<p class="m-0 text-fg-muted"><Status label="Checking this computer" tone="info" spin /></p>
	{/if}

	<Banner tone="info">
		<strong>What Yard can do on this computer.</strong> Agents work inside containers in the folder you choose. New workspaces, other people's terminals and agent sign-ins wait for your yes here. You can change this later under Privacy &amp; control.
	</Banner>

	{#if ready}
		<TextField label="Folder for workspaces" value={folder} placeholder={dataDir} oninput={(v: string) => (folder = v)} />
	{/if}

	{#if task?.kind === "setup"}
		<p class="m-0 text-small" data-setup-progress>
			{#if task.running}<Status label={setupLine && setupLine.type === "step" ? `${setupLine.step}: ${setupLine.detail}` : "Connecting this computer"} tone="info" spin />
			{:else if task.ok}<Status label="Connected" tone="ok" />
			{:else}<Status label={task.error?.title ?? "Setup stopped"} tone="danger" />{/if}
		</p>
	{/if}

	<div class="flex flex-wrap items-center gap-3">
		<span class="flex-1 text-small text-fg-muted">Problem? <a class="font-semibold text-accent-text underline" href={guide} target="_blank" rel="noreferrer">Setup guide</a></span>
		<Button variant="ghost" onclick={oncheck} disabled={!!task?.running}>Check again</Button>
		<Button variant="primary" size="lg" disabled={!ready || !!task?.running} loading={task?.kind === "setup" && task.running} onclick={() => oncontinue(chosen)}>Continue</Button>
	</div>
</section>
