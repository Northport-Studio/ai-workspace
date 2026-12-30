<script lang="ts">
	/*
	 * Organization settings, over whatever page is open: the former `/{org}/settings/*` pages as sections
	 * (`?org-settings=<section>`, see `./tabs.ts`). Each section saves its own changes, so the
	 * foot only closes the dialog.
	 */
	import { Banner, Button, DialogFooter, SettingsDialogShell } from "@yard/shared/ui";
	import type { OrgState } from "#lib/state/orgs.svelte.ts";
	import { SETTINGS_SECTIONS } from "#lib/format/settings-sections.ts";
	import ApiKeysSection from "./ApiKeysSection.svelte";
	import GeneralSection from "./GeneralSection.svelte";
	import IntegrationsSection from "./IntegrationsSection.svelte";
	import MembersSection from "./MembersSection.svelte";
	import ModelsSection from "./ModelsSection.svelte";
	import RepositoriesSection from "./RepositoriesSection.svelte";
	import StorageSection from "./StorageSection.svelte";
	import UsageSection from "./UsageSection.svelte";
	import VaultSection from "./VaultSection.svelte";
	import type { IntegrationsState } from "#lib/integrations/integrations.svelte.ts";
	import type { OrgUsageState } from "#lib/settings/org-usage.svelte.ts";

	interface Props {
		orgState: OrgState;
		/** The section on screen: an id of `SETTINGS_SECTIONS`. */
		section: string;
		onsection: (section: string) => void;
		onclose: () => void;
		/** The Integrations section's model, while it is open. */
		integrations: IntegrationsState | null;
		/** The Usage section's model, while it is open. */
		usage: OrgUsageState | null;
	}

	let { orgState, section, onsection, onclose, integrations, usage }: Props = $props();

	const org = $derived(orgState.org);
	// Sections for admins are offered to admins only; one opened by its address still shows, and explains itself.
	const items = $derived(SETTINGS_SECTIONS.filter((s) => !s.admin || orgState.isAdmin || s.id === section).map((s) => ({ value: s.id, label: s.label })));
	const title = $derived(SETTINGS_SECTIONS.find((s) => s.id === section)?.label ?? "Settings");
</script>

<svelte:head><title>{title} · Settings · {org?.name ?? "Yard"}</title></svelte:head>

<SettingsDialogShell title="Organization settings" subtitle={org?.name} {items} value={section} tabsLabel="Organization settings" idPrefix="org-settings" closeLabel="Close organization settings" onchange={onsection} {onclose} data-dialog="org-settings" data-org-settings-section={section}>
	<!-- A section that fails to render says so here, instead of taking the whole page to the error screen. -->
	<svelte:boundary onerror={(error) => console.error("organization settings:", error)}>
		{#if section === "members"}
			<MembersSection {orgState} />
		{:else if section === "repositories"}
			<RepositoriesSection {orgState} />
		{:else if section === "models"}
			<ModelsSection {orgState} />
		{:else if section === "integrations"}
			{#if integrations}<IntegrationsSection {orgState} {integrations} />{/if}
		{:else if section === "storage"}
			<StorageSection {orgState} />
		{:else if section === "vault"}
			<VaultSection {orgState} />
		{:else if section === "usage"}
			{#if usage}<UsageSection {orgState} {usage} />{/if}
		{:else if section === "api-keys"}
			<ApiKeysSection {orgState} />
		{:else}
			<GeneralSection {orgState} />
		{/if}
		{#snippet failed(error, reset)}
			<div class="flex flex-col items-start gap-[10px]" data-settings-error>
				<Banner tone="red">This section could not be shown: {(error as Error)?.message || "something went wrong"}.</Banner>
				<Button variant="secondary" size="sm" onclick={reset}>Try again</Button>
			</div>
		{/snippet}
	</svelte:boundary>
	{#snippet footer()}
		<DialogFooter justify="between">
			<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)" data-org-settings-saved>Each section saves its own changes</span>
			<Button variant="secondary" size="sm" class="!px-[14px]" onclick={onclose}>Done</Button>
		</DialogFooter>
	{/snippet}
</SettingsDialogShell>
