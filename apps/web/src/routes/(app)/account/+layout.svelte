<script lang="ts">
	/*
	 * The account pages are tabs of the account settings dialog now. An old address (`/account/security`,
	 * `/account#agents`, GitHub coming back to `/account/github?github=…`) opens that tab over the dashboard of the
	 * organization open last. Without an organization there is no dashboard: the dialog opens here, on its own.
	 */
	import { onMount } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Spinner } from "@yard/shared/ui";
	import AccountSettingsDialog from "#lib/account/AccountSettingsDialog.svelte";
	import { accountTabFromPath, ACCOUNT_PARAM, parseAccountTab } from "#lib/account/tabs.ts";
	import { appearance } from "#lib/state/appearance.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { LAST_ORG_KEY } from "#lib/format/nav.ts";

	let { children } = $props();

	/** Set when there is no organization to go to: the dialog is shown on this page. */
	let standalone = $state(false);

	onMount(() => {
		const tab = accountTabFromPath(page.url.pathname, location.hash);
		const last = localStorage.getItem(LAST_ORG_KEY);
		const slug = auth.orgs.find((o) => o.slug === last)?.slug ?? auth.orgs[0]?.slug;
		if (!slug) {
			standalone = true;
			if (page.url.searchParams.get(ACCOUNT_PARAM) !== tab) void goto(`${page.url.pathname}?${ACCOUNT_PARAM}=${tab}`, { replaceState: true });
			return;
		}
		const params = new URLSearchParams({ [ACCOUNT_PARAM]: tab });
		const github = page.url.searchParams.get("github");
		if (github) params.set("github", github);
		// Back from Stripe's checkout for a license.
		const checkout = page.url.searchParams.get("checkout");
		if (checkout) params.set("checkout", checkout);
		void goto(`/${slug}?${params}`, { replaceState: true });
	});

	const tab = $derived(parseAccountTab(page.url.searchParams.get(ACCOUNT_PARAM)) ?? "profile");
</script>

{#if standalone}
	<div class="min-h-dvh bg-bg"></div>
	<AccountSettingsDialog user={auth.user} {appearance} {tab} ontab={(next) => goto(`${page.url.pathname}?${ACCOUNT_PARAM}=${next}`, { replaceState: true })} onclose={() => goto("/app")} />
{:else}
	<div class="grid min-h-dvh place-items-center bg-bg"><Spinner size={20} /></div>
{/if}
<div class="hidden">{@render children()}</div>
