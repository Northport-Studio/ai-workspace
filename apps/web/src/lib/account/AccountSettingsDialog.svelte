<script lang="ts">
	/* Account settings, over whatever page is open: the former `/account/*` pages as tabs (`?account=<tab>`). */
	import { onMount } from "svelte";
	import { Banner, Button, Icon, IconButton, Modal, Tabs } from "@yard/shared/ui";
	import type { Appearance } from "#lib/state/appearance.svelte.ts";
	import type { User } from "#lib/state/auth.svelte.ts";
	import { ACCOUNT_SECTIONS, type AccountSection } from "#lib/format/settings-sections.ts";
	import AgentsTab from "./AgentsTab.svelte";
	import ApiKeysTab from "./ApiKeysTab.svelte";
	import AppearanceTab from "./AppearanceTab.svelte";
	import ContextTab from "./ContextTab.svelte";
	import EmailTab from "./EmailTab.svelte";
	import GithubTab from "./GithubTab.svelte";
	import IntegrationsTab from "./IntegrationsTab.svelte";
	import LicenseTab from "./LicenseTab.svelte";
	import ProfileTab from "./ProfileTab.svelte";
	import SecurityTab from "./SecurityTab.svelte";

	interface Props {
		/** The signed-in person; null shows the sign-in line. */
		user: User | null;
		appearance: Appearance;
		tab: AccountSection;
		ontab: (tab: AccountSection) => void;
		onclose: () => void;
	}

	let { user, appearance, tab, ontab, onclose }: Props = $props();

	const items = ACCOUNT_SECTIONS.map((section) => ({ value: section.id, label: section.label }));
	const title = $derived(ACCOUNT_SECTIONS.find((section) => section.id === tab)?.label ?? "Account");

	onMount(() => {
		const timer = setTimeout(() => document.getElementById(`account-tab-${tab}`)?.focus({ preventScroll: true }), 0);
		return () => clearTimeout(timer);
	});
	import FeedbackButton from "#lib/feedback/FeedbackButton.svelte";
</script>

<svelte:head><title>{title} · Account · Yard</title></svelte:head>

<Modal width={880} height={620} sheet label="Account settings" {onclose}>
	<div class="relative flex min-h-0 flex-1 flex-col" data-dialog="account-settings" data-page="account" data-account-tab={tab}>
		<div class="flex flex-none flex-col gap-[2px] border-b border-line py-[14px] pl-[20px] pr-[56px]">
			<h2 class="m-0 text-body font-semibold">Account settings</h2>
			{#if user}<p class="m-0 truncate text-small text-fg-muted">Signed in as {user.email}</p>{/if}
		</div>
		<div class="flex min-h-0 flex-1 max-sm:flex-col">
			<Tabs variant="rail" layout="auto" {items} value={tab} label="Account" idPrefix="account" onchange={(value) => ontab(value as AccountSection)} />
			<div id="account-panel" role="tabpanel" aria-labelledby="account-tab-{tab}" class="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto px-[20px] py-[16px]" data-account-panel={tab}>
				<svelte:boundary onerror={(error) => console.error("account settings:", error)}>
					{#if !user}
						<p class="m-0 text-body text-fg-muted">Sign in to change your account.</p>
					{:else if tab === "profile"}
						<ProfileTab {user} />
					{:else if tab === "license"}
						<LicenseTab />
					{:else if tab === "appearance"}
						<AppearanceTab {appearance} />
					{:else if tab === "context"}
						<ContextTab />
					{:else if tab === "security"}
						<SecurityTab {user} />
					{:else if tab === "email"}
						<EmailTab {user} />
					{:else if tab === "agents"}
						<AgentsTab />
					{:else if tab === "github"}
						<GithubTab />
					{:else if tab === "integrations"}
						<IntegrationsTab />
					{:else}
						<ApiKeysTab />
					{/if}
					{#snippet failed(error, reset)}
						<div class="flex flex-col items-start gap-[10px]">
							<Banner tone="red">This tab could not be shown: {(error as Error)?.message || "something went wrong"}.</Banner>
							<Button variant="secondary" size="sm" onclick={reset}>Try again</Button>
						</div>
					{/snippet}
				</svelte:boundary>
			</div>
		</div>
		<div class="absolute right-[14px] top-[14px] flex items-center gap-1"><FeedbackButton where={{}} /><IconButton label="Close account settings" variant="bare" onclick={onclose}><Icon name="close" size={14} /></IconButton></div>
	</div>
</Modal>
