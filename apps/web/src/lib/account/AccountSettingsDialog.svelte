<script lang="ts">
	/* Account settings, over whatever page is open: the former `/account/*` pages as tabs (`?account=<tab>`). */
	import { Banner, Button, SettingsDialogShell } from "@yard/shared/ui";
	import type { Appearance } from "#lib/state/appearance.svelte.ts";
	import type { User } from "#lib/state/auth.svelte.ts";
	import { ACCOUNT_SECTIONS, type AccountSection } from "#lib/format/settings-sections.ts";
	import AgentsTab from "./AgentsTab.svelte";
	import ApiKeysTab from "./ApiKeysTab.svelte";
	import AppearanceTab from "./AppearanceTab.svelte";
	import ComposerTab from "./ComposerTab.svelte";
	import ContextTab from "./ContextTab.svelte";
	import EmailTab from "./EmailTab.svelte";
	import GithubTab from "./GithubTab.svelte";
	import IntegrationsTab from "./IntegrationsTab.svelte";

	import ProfileTab from "./ProfileTab.svelte";
	import SecurityTab from "./SecurityTab.svelte";

	interface Props {
		/** The signed-in person; null shows the sign-in line. */
		user: User | null;
		appearance: Appearance;
		tab: AccountSection;
		ontab: (tab: AccountSection) => void;
		onclose: () => void;
		/** The Send feedback dialog is open, and what opens it: the app's one dialog (`feedback.svelte.ts`). */
		feedbackOpen: boolean;
		onfeedback: () => void;
	}

	let { user, appearance, tab, ontab, onclose, feedbackOpen, onfeedback }: Props = $props();

	const items = ACCOUNT_SECTIONS.map((section) => ({ value: section.id, label: section.label }));
	const title = $derived(ACCOUNT_SECTIONS.find((section) => section.id === tab)?.label ?? "Account");
	import FeedbackButton from "#lib/feedback/FeedbackButton.svelte";
</script>

<svelte:head><title>{title} · Account · Yard</title></svelte:head>

<SettingsDialogShell title="Account settings" subtitle={user ? `Signed in as ${user.email}` : undefined} {items} value={tab} tabsLabel="Account" idPrefix="account" closeLabel="Close account settings" onchange={(value) => ontab(value as AccountSection)} {onclose} panelData={{ "data-account-panel": tab }} data-dialog="account-settings" data-page="account" data-account-tab={tab}>
	<svelte:boundary onerror={(error) => console.error("account settings:", error)}>
		{#if !user}
			<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">Sign in to change your account.</p>
		{:else if tab === "profile"}
			<ProfileTab {user} />
		{:else if tab === "appearance"}
			<AppearanceTab {appearance} />
		{:else if tab === "context"}
			<ContextTab />
		{:else if tab === "composer"}
			<ComposerTab />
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
	{#snippet headerTools()}<FeedbackButton open={feedbackOpen} onshow={onfeedback} />{/snippet}
</SettingsDialogShell>
