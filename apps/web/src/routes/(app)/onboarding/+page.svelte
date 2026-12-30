<script lang="ts">
	import { onMount, tick } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { AuthShell, Banner, Button } from "@yard/shared/ui";
	import AppearanceFields from "#lib/account/AppearanceFields.svelte";
	import DefaultContextFields from "#lib/account/DefaultContextFields.svelte";
	import { Onboarding } from "#lib/onboarding/onboarding.svelte.ts";
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { safeNext } from "#lib/format/nav.ts";

	const onboarding = new Onboarding();

	/** Where the person was going when the steps came up (an invitation's organization, a link they opened). */
	const next = $derived(safeNext(page.url.searchParams.get("next")) ?? "/app");

	let heading = $state<HTMLHeadingElement>();

	onMount(() => void onboarding.load());

	/** The other step replaces this one on the same page: its heading is focused, so a screen reader says where it is. */
	async function show(step: 1 | 2) {
		onboarding.step = step;
		await tick();
		heading?.focus();
		window.scrollTo(0, 0);
	}

	async function leave(done: Promise<boolean>) {
		if (await done) await goto(next, { replaceState: true });
	}
</script>

<svelte:head><title>Set up your account · Yard</title></svelte:head>

<AuthShell steps>
	{#snippet trailing()}Signed in as {auth.user?.email}{/snippet}
	<form
		class="contents"
		aria-labelledby="onboarding-title"
		data-page="onboarding"
		data-onboarding-step={onboarding.step}
		onsubmit={(event) => {
			event.preventDefault();
			if (onboarding.step === 1) void show(2);
			else void leave(onboarding.finish());
		}}
	>
		<div class="flex flex-col gap-2">
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Step {onboarding.step} of 2</p>
			<h1 id="onboarding-title" bind:this={heading} tabindex="-1" class="m-0 text-h1 font-bold outline-none">{onboarding.step === 1 ? "Choose how Yard looks" : "Choose what the agent reads when nothing is selected"}</h1>
			<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">
				{onboarding.step === 1 ? "Kept in this browser. Change it any time in Account settings, under Appearance." : "This is the context of a request you send without selecting blocks first. A selection always wins over it."}
			</p>
		</div>

		{#if onboarding.step === 1}
			<AppearanceFields theme={appearance.theme} scale={appearance.scale} ontheme={(theme) => appearance.setTheme(theme)} font={appearance.font} onscale={(scale) => appearance.setScale(scale)} onfont={(font) => appearance.setFont(font)} />
		{:else}
			<DefaultContextFields workspace={onboarding.workspace} project={onboarding.project} onworkspace={(value) => (onboarding.workspace = value)} onproject={(value) => (onboarding.project = value)} />
		{/if}

		{#if onboarding.error}<Banner tone="red">{onboarding.error}</Banner>{/if}

		<div class="flex items-center gap-2 border-t border-line pt-4">
			{#if onboarding.step === 2}<Button variant="ghost" size="lg" disabled={!!onboarding.pending} onclick={() => show(1)}>Back</Button>{/if}
			<span class="flex-1"></span>
			<Button variant="ghost" size="lg" loading={onboarding.pending === "skip"} disabled={!!onboarding.pending} onclick={() => leave(onboarding.skip())}>Skip setup</Button>
			<Button variant="primary" type="submit" loading={onboarding.pending === "finish"} disabled={!!onboarding.pending}>{onboarding.step === 1 ? "Continue" : "Finish setup"}</Button>
		</div>
	</form>
</AuthShell>
