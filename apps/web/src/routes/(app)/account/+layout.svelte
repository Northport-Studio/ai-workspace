<script lang="ts">
	import { page } from "$app/state";
	import { Icon, PageHeader, SettingsLayout } from "@yard/shared/ui";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { ACCOUNT_SECTIONS } from "#lib/state/settings-sections.ts";

	let { children } = $props();

	const path = $derived(page.url.pathname.replace(/\/$/, "") || "/");
	const items = $derived(ACCOUNT_SECTIONS.map((section) => ({ id: section.id, label: section.label, href: section.path, active: path === section.path })));
</script>

<!-- The same frame as an organization's settings: the page header, the sections on the left, the open one beside them. -->
<div class="min-h-dvh bg-bg text-fg pad-safe">
	<div class="mx-auto box-content flex max-w-[1100px] flex-col gap-[22px] px-[16px] pb-[60px] pt-[24px] md:px-[32px] md:pt-[36px]" data-page="account">
		<a href="/app" class="-mb-[8px] inline-flex min-h-6 items-center gap-1 self-start text-small text-fg-muted no-underline hover:text-fg"><Icon name="chevron-left" size={16} />Back to app</a>
		<PageHeader title="Account" description={auth.user ? `Signed in as ${auth.user.email}.` : undefined} />
		{#if auth.user}
			<SettingsLayout {items} label="Account">
				<div class="flex w-full max-w-[640px] flex-col gap-3">{@render children()}</div>
			</SettingsLayout>
		{/if}
	</div>
</div>
