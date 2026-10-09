<script lang="ts">
	import { onMount } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Banner, Button, SettingsHeading } from "@yard/shared/ui";
	import { githubResultText, GithubState } from "#lib/state/github.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import GithubAccount from "#lib/repos/GithubAccount.svelte";

	const github = new GithubState();

	onMount(() => {
		void github.loadMe();
		// GitHub sends the browser back here with `?github=connected|failed`.
		const result = page.url.searchParams.get("github");
		if (result) {
			const message = githubResultText(result);
			if (message) toasts.show(message.text, message.tone);
			void goto("/account/github", { replaceState: true });
		}
	});
</script>

<svelte:head><title>GitHub · Account · Yard</title></svelte:head>

<div class="contents" data-account-section="github">
	<SettingsHeading first id="github" title="GitHub" description="Commits, pushes and pull requests are made as you. Each person connects their own account." />
	{#if github.error && !github.me}
		<Banner tone="red">
			{github.error}
			{#snippet action()}<Button variant="secondary" size="sm" onclick={() => github.loadMe()}>Try again</Button>{/snippet}
		</Banner>
	{:else}
		<GithubAccount {github} next="/account/github" />
	{/if}
</div>
