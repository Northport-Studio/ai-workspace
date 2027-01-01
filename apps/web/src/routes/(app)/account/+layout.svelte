<script lang="ts">
	/*
	 * The old account pages (`/account/security`, `/account#agents`, GitHub coming back to `/account/github?github=…`):
	 * redirects only. Each goes to its section of the settings pages in the organization open last (`?account=<tab>`,
	 * which the org layout sends to `/<org>/settings/…`, O58). Without an organization there are no settings pages: the
	 * person goes to `/app` to make or join one.
	 */
	import { onMount } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Spinner } from "@yard/shared/ui";
	import { accountTabFromPath, ACCOUNT_PARAM } from "#lib/account/tabs.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { LAST_ORG_KEY } from "#lib/format/nav.ts";

	let { children } = $props();

	onMount(() => {
		const tab = accountTabFromPath(page.url.pathname, location.hash);
		const last = localStorage.getItem(LAST_ORG_KEY);
		const slug = auth.orgs.find((o) => o.slug === last)?.slug ?? auth.orgs[0]?.slug;
		if (!slug) return void goto("/app", { replaceState: true });
		const params = new URLSearchParams({ [ACCOUNT_PARAM]: tab });
		const github = page.url.searchParams.get("github");
		if (github) params.set("github", github);
		void goto(`/${slug}/all?${params}`, { replaceState: true });
	});
</script>

<div class="wait"><Spinner size={20} /></div>
<div hidden>{@render children()}</div>

<style>
	.wait {
		display: grid;
		place-items: center;
		min-height: 100dvh;
		background: var(--bg);
	}
</style>
