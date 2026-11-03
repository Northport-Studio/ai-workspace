<script lang="ts">
	import { Banner, Button, SettingsHeading } from "@yard/shared/ui";
	import GithubAccount from "#lib/repos/GithubAccount.svelte";
	import { githubTab } from "./github-tab.svelte.ts";

	const { github } = githubTab();
</script>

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
