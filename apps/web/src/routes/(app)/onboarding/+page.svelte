<script lang="ts">
	/*
	 * A new account's three screens, as `.p-choice` tiles: how Yard looks (theme, 13px Compact or 14px Comfortable, and
	 * the font: Geist, Atkinson Hyperlegible or OpenDyslexic), what the agent reads when nothing is selected, and where
	 * the first project starts.
	 */
	import { onMount, tick } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Alert, AuthShell, Button, Icon, Progress, type IconName } from "@yard/shared/ui";
	import { PROJECT_CHOICES, WORKSPACE_CHOICES } from "#lib/format/default-context.ts";
	import { defaultStart, firstProjectChoices, firstProjectHref, type FirstProjectStart } from "#lib/onboarding/first-project.ts";
	import { Onboarding } from "#lib/onboarding/onboarding.svelte.ts";
	import { appearance, type Font, type Scale, type Theme } from "#lib/state/appearance.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { safeNext } from "#lib/format/nav.ts";

	interface Tile {
		value: string;
		label: string;
		description: string;
		icon?: IconName;
		/** A line set in the font itself. */
		sampleClass?: string;
	}

	const onboarding = new Onboarding();

	/** Where the person was going when the steps came up (an invitation's organization, a link they opened). */
	const next = $derived(safeNext(page.url.searchParams.get("next")) ?? "/app");
	const starts = $derived(firstProjectChoices(next));

	const THEMES: Tile[] = [
		{ value: "system", label: "System", description: "Follow the light or dark setting of this device.", icon: "monitor" },
		{ value: "light", label: "Light", description: "Dark text on light surfaces.", icon: "sun" },
		{ value: "dark", label: "Dark", description: "Light text on dark grey surfaces.", icon: "moon" },
	];
	const SCALES: Tile[] = [
		{ value: "compact", label: "Compact", description: "13px text and 28px rows: the most on screen." },
		{ value: "comfortable", label: "Comfortable", description: "14px text and 30px rows." },
	];
	const FONTS: Tile[] = [
		{ value: "geist", label: "Default", description: "Geist, Yard's interface font.", sampleClass: "font-default" },
		{ value: "atkinson", label: "Atkinson Hyperlegible", description: "Letters that are hard to mistake for each other.", sampleClass: "font-atkinson" },
		{ value: "opendyslexic", label: "Dyslexia-friendly", description: "OpenDyslexic: heavier letter bottoms keep letters from turning.", sampleClass: "font-dyslexic" },
	];
	const STEPS = [
		{ title: "Choose how Yard looks", lead: "Kept in this browser. Change it any time in Account settings, under Appearance." },
		{ title: "Choose what the agent reads when nothing is selected", lead: "This is the context of a request you send without selecting blocks first. A selection always wins over it." },
		{ title: "Your first project", lead: "Where your first project starts. Nothing is made until you say so." },
	] as const;
	const current = $derived(STEPS[onboarding.step - 1] ?? STEPS[0]);

	let heading = $state<HTMLHeadingElement>(); // ui-state: the heading focused when the step changes

	onMount(() => {
		onboarding.start = defaultStart(next);
		void onboarding.load();
	});

	/** The next step replaces this one on the same page: its heading is focused, so a screen reader says where it is. */
	async function show(step: 1 | 2 | 3) {
		onboarding.step = step;
		await tick();
		heading?.focus();
		window.scrollTo(0, 0);
	}

	async function leave(done: Promise<boolean>, href: string) {
		if (await done) await goto(href, { replaceState: true });
	}
</script>

<svelte:head><title>Set up your account · Yard</title></svelte:head>

{#snippet tiles(name: string, legend: string, hint: string, options: Tile[], value: string, onselect: (value: string) => void)}
	<fieldset class="ob-set" data-onboarding-group={name}>
		<legend class="ob-legend"><span class="p-h4">{legend}</span><span class="p-c2">{hint}</span></legend>
		<div class="ob-tiles">
			{#each options as option (option.value)}
				<label class={["p-choice", "ob-tile", { on: value === option.value }]} data-choice={option.value}>
					<span class="p-radio"><input type="radio" {name} value={option.value} checked={value === option.value} onchange={() => onselect(option.value)} /><span class="p-dot"></span></span>
					<span class="ob-tile-text">
						<span class="ob-tile-label">{#if option.icon}<Icon name={option.icon} size="sm" />{/if}{option.label}</span>
						<span class="p-sub">{option.description}</span>
						{#if option.sampleClass}<span class={["ob-sample", option.sampleClass]}>Bulk select in the asset library</span>{/if}
					</span>
				</label>
			{/each}
		</div>
	</fieldset>
{/snippet}

<AuthShell steps>
	{#snippet trailing()}Signed in as {auth.user?.email}{/snippet}
	<form
		class="ob-form"
		aria-labelledby="onboarding-title"
		data-page="onboarding"
		data-onboarding-step={onboarding.step}
		onsubmit={(event) => {
			event.preventDefault();
			if (onboarding.step < 3) void show((onboarding.step + 1) as 2 | 3);
			else void leave(onboarding.finish(), firstProjectHref(onboarding.start, next));
		}}
	>
		<div class="ob-head">
			<Progress value={(onboarding.step / 3) * 100} label="Step {onboarding.step} of 3" />
			<p class="p-c2">Step {onboarding.step} of 3</p>
			<h1 id="onboarding-title" class="p-h1 ob-title" bind:this={heading} tabindex="-1">{current.title}</h1>
			<p class="p-c2">{current.lead}</p>
		</div>

		{#if onboarding.step === 1}
			<div data-appearance="theme">{@render tiles("theme", "Theme", "Light and dark are equal; System switches with your device.", THEMES, appearance.theme, (v) => appearance.setTheme(v as Theme))}</div>
			<div data-appearance="text-size">{@render tiles("text-size", "Text size", "Your browser's zoom and font size settings work as well.", SCALES, appearance.scale, (v) => appearance.setScale(v as Scale))}</div>
			<div data-appearance="font">{@render tiles("font", "Font", "For the interface and what you read in it. Code stays in the mono font.", FONTS, appearance.font, (v) => appearance.setFont(v as Font))}</div>
		{:else if onboarding.step === 2}
			<div data-default-context="workspace">{@render tiles("default-context-workspace", "On a workspace board", "Kept on your account, for every workspace you are in.", WORKSPACE_CHOICES, onboarding.workspace, (v) => (onboarding.workspace = v as typeof onboarding.workspace))}</div>
			<div data-default-context="project">{@render tiles("default-context-project", "In a project", "A project has its spec, its linked blocks and its worktrees.", PROJECT_CHOICES, onboarding.project, (v) => (onboarding.project = v as typeof onboarding.project))}</div>
		{:else}
			<div data-onboarding-start>{@render tiles("first-project", "Start from", "You can make more organizations and projects later.", starts, onboarding.start, (v) => (onboarding.start = v as FirstProjectStart))}</div>
		{/if}

		{#if onboarding.error}<Alert tone="danger" title="Not saved">{onboarding.error}</Alert>{/if}

		<div class="ob-foot">
			{#if onboarding.step > 1}<Button variant="ghost" size="lg" disabled={!!onboarding.pending} onclick={() => show((onboarding.step - 1) as 1 | 2)}>Back</Button>{/if}
			<span class="ob-grow"></span>
			<Button variant="ghost" size="lg" loading={onboarding.pending === "skip"} disabled={!!onboarding.pending} onclick={() => leave(onboarding.skip(), next)}>Skip setup</Button>
			<Button variant="primary" type="submit" size="lg" loading={onboarding.pending === "finish"} disabled={!!onboarding.pending}>{onboarding.step < 3 ? "Continue" : "Finish setup"}</Button>
		</div>
	</form>
</AuthShell>

<style>
	.ob-form {
		display: flex;
		flex-direction: column;
		gap: var(--s5);
	}
	.ob-head {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	.ob-head p {
		margin: 0;
	}
	.ob-title {
		margin: 0;
		outline: none;
	}
	.ob-set {
		margin: 0;
		padding: 0;
		border: none;
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	.ob-legend {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 0;
		margin-bottom: var(--s2);
		font-size: var(--text-sm);
	}
	.ob-tiles {
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	.ob-tile {
		padding: var(--s3);
		border: 1px solid var(--line);
		border-radius: var(--r-3);
		background: var(--panel);
		cursor: pointer;
	}
	.ob-tile:hover {
		background: var(--hover);
	}
	.ob-tile.on {
		border-color: var(--accent);
		background: var(--accent-soft);
	}
	.ob-tile:has(input:focus-visible) {
		box-shadow: var(--focus);
	}
	.ob-tile-text {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.ob-tile-label {
		display: inline-flex;
		align-items: center;
		gap: var(--s2);
		font-weight: 500;
		color: var(--text);
	}
	.ob-sample {
		margin-top: var(--s1);
		color: var(--text);
	}
	.ob-foot {
		display: flex;
		align-items: center;
		gap: var(--s2);
		padding-top: var(--s4);
		border-top: 1px solid var(--line);
	}
	.ob-grow {
		flex: 1;
	}
	/* Phone: one column with 48px tiles and buttons. */
	@media (max-width: 767px) {
		.ob-tile {
			min-height: 48px;
		}
		.ob-foot {
			flex-wrap: wrap;
		}
		.ob-foot :global(.p-btn) {
			min-height: 48px;
		}
	}
</style>
