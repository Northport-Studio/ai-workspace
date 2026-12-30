<script lang="ts">
	/**
	 * Setup: the browser added this computer, but its setup stopped (most often a missing dependency). How
	 * workspaces run, what is missing (installed when the person says so), then "Finish setting up", which carries on
	 * from the token the connection saved. Nothing is asked in the browser again.
	 */
	import { Banner, Button, Segmented, Status } from "@yard/shared/ui";
	import CheckList from "./CheckList.svelte";
	import DirectWarning from "./DirectWarning.svelte";
	import type { CheckResult, RunMode, Task } from "@yard/shared/desktop";

	interface Props {
		checks: CheckResult[] | null;
		task: Task | null;
		dataDir: string;
		platform: string;
		/** With containers (Docker) or without; the checks shown are for this one. */
		mode: RunMode;
		/** A runner the CLI installed here already: offered to be managed rather than a second one. */
		existing: { dataDir: string }[];
		ready: boolean;
		oninstall: (dep: string) => void;
		oncheck: () => void;
		onmode: (mode: RunMode) => void;
		onfinish: (mode: RunMode) => void;
		onadopt: (dataDir: string) => void;
	}
	let { checks, task, dataDir, platform, mode, existing, ready, oninstall, oncheck, onmode, onfinish, onadopt }: Props = $props();
	let confirmed = $state(false);
	const MODES = [
		{ value: "docker", label: "With containers (recommended)" },
		{ value: "direct", label: "Without containers" },
	];
	const canFinish = $derived(ready && (mode === "docker" || confirmed));
	// The onboarding order (Workspace → Your tools → Computer → AI → …): this screen is the Computer step, in three
	// parts; the AI sign-in follows in the browser once this computer is online.
	const steps = ["Workspace", "Your tools", "Computer: connected", "Get it ready", "Finish setting up", "AI (next, in the browser)"];
	const settingUp = $derived(task?.kind === "setup" || task?.kind === "connect" ? task : null);
	const current = $derived(settingUp?.running ? 4 : 3);
	const guide = $derived(`https://useyard.app/docs/install/desktop#${platform === "win32" ? "windows" : platform === "darwin" ? "mac" : "linux"}`);
	const setupLine = $derived(settingUp ? [...settingUp.events].reverse().find((e) => e.type === "step") : undefined);
	const stopped = $derived(settingUp && !settingUp.running && settingUp.ok === false ? settingUp : null);
	const reason = $derived(stopped ? (stopped.error?.title ?? ([...stopped.events].reverse().find((e) => e.type === "next" || e.type === "detail") as { text: string } | undefined)?.text) : undefined);
</script>

<section class="mx-auto flex w-full max-w-3xl flex-col gap-4 py-6" data-screen="setup">
	<ol class="m-0 flex list-none flex-wrap gap-2 p-0 text-(length:--text-sm)/(--lh) text-(--text-2)" aria-label="Setup steps">
		{#each steps as s, i (s)}
			<li class={i === current ? "font-semibold text-fg" : ""} aria-current={i === current ? "step" : undefined}>{i > 0 ? "· " : ""}{s}</li>
		{/each}
	</ol>
	<div>
		<h1 class="m-0 text-h2 font-bold">Getting this computer ready</h1>
		<p class="m-0 mt-1 text-(--text-2)">You chose to run workspaces here. Yard checks what it needs and installs what is missing when you say so. This takes a few minutes the first time. Then the browser carries on with signing in to an AI on this computer.</p>
	</div>

	{#if existing.length}
		<Banner tone="info">
			Yard already runs on this computer (in {existing[0]!.dataDir}).
			{#snippet action()}<Button size="sm" onclick={() => onadopt(existing[0]!.dataDir)}>Manage it here</Button>{/snippet}
		</Banner>
	{/if}

	{#if stopped && reason}
		<Banner tone="amber"><span data-setup-stopped>Setup stopped: {reason.replace(/[.\s]+$/, "")}. Fix what is marked below, then finish.</span></Banner>
	{/if}

	<div class="flex flex-col gap-2" data-mode={mode}>
		<p class="m-0 font-semibold">How should workspaces run here?</p>
		<Segmented items={MODES} value={mode} onchange={(v: string) => onmode(v as RunMode)} role="radio" label="How workspaces run" disabled={!!settingUp?.running} />
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">
			{mode === "docker" ? `Each workspace gets its own container, kept apart from your files and from each other. Needs Docker Desktop${platform === "win32" ? " and WSL 2" : ""}.` : "Workspaces run as programs on this computer: what agents open shows on your screen."}
		</p>
	</div>

	{#if mode === "direct"}
		<DirectWarning {platform} {confirmed} onconfirm={(v: boolean) => (confirmed = v)} />
	{/if}

	{#if checks}
		<CheckList {checks} {task} {oninstall} />
	{:else}
		<p class="m-0 text-(--text-2)"><Status label="Checking this computer" tone="info" spin /></p>
	{/if}

	<Banner tone="info">
		<strong>What Yard can do on this computer.</strong> {mode === "docker" ? "Agents work inside containers" : "Agents work as your account"}, in <span class="font-mono">{dataDir}</span>. New workspaces, other people's terminals and agent sign-ins wait for your yes here. You can change this later under Privacy &amp; control.
	</Banner>

	{#if settingUp?.running}
		<p class="m-0 text-(length:--text-sm)/(--lh)" data-setup-progress>
			<Status label={setupLine && setupLine.type === "step" ? `${setupLine.step}: ${setupLine.detail}` : "Setting up this computer"} tone="info" spin />
		</p>
	{/if}

	<div class="flex flex-wrap items-center gap-3">
		<span class="flex-1 text-(length:--text-sm)/(--lh) text-(--text-2)">Problem? <a class="font-semibold text-accent-text underline" href={guide} target="_blank" rel="noreferrer">Setup guide</a></span>
		<Button variant="ghost" onclick={oncheck} disabled={!!task?.running}>Check again</Button>
		<Button variant="primary" size="lg" disabled={!canFinish || !!task?.running} loading={!!settingUp?.running} onclick={() => onfinish(mode)} data-finish-setup>Finish setting up</Button>
	</div>
</section>
