<script lang="ts">
	import { page } from "$app/state";
	import { PageHeader, SettingsLayout } from "@yard/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { ACCOUNT_SECTIONS } from "#lib/state/settings-sections.ts";

	let { children } = $props();

	const path = $derived(page.url.pathname.replace(/\/$/, "") || "/");
	const items = $derived(ACCOUNT_SECTIONS.map((section) => ({ id: section.id, label: section.label, href: section.path, active: path === section.path })));
</script>

<!-- The same frame as an organization's settings: the page header, the sections on the left, the open one beside them. -->
<div class="min-h-screen bg-bg text-fg">
	<div class="mx-auto box-content flex max-w-[1100px] flex-col gap-[22px] px-[16px] pb-[60px] pt-[24px] md:px-[32px] md:pt-[36px]" data-page="account">
		<a href="/app" class="-mb-[8px] self-start text-small text-fg-muted hover:text-fg">← Back to app</a>
		<PageHeader title="Account" description={auth.user ? `Signed in as ${auth.user.email}.` : undefined} />
		{#if auth.user}
			<SettingsLayout {items} label="Account">
				{@render children()}
			</SettingsLayout>
		{/if}
	</div>
</div>
