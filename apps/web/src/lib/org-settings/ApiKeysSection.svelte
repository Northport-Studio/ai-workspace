<script lang="ts">
	/* Organization settings, API keys: keys that act for the organization (admins). */
	import { Banner } from "@yard/shared/ui";
	import ApiKeysPanel from "#lib/settings/ApiKeysPanel.svelte";
	import type { OrgState } from "#lib/state/orgs.svelte.ts";
	import { apiKeysSection } from "./api-keys-section.svelte.ts";

	interface Props {
		orgState: OrgState;
	}

	let { orgState }: Props = $props();

	const { keys } = apiKeysSection(() => orgState);
</script>

<div class="flex w-full max-w-[640px] flex-col gap-3">
	{#if orgState.org && !orgState.isAdmin}
		<Banner tone="info">Only org admins manage this organization's API keys.</Banner>
	{:else}
		<ApiKeysPanel {keys} kind="organization" description="Keys that act for this organization only: deploy pipelines and shared scripts. Each acts as a member or an admin, never more than the admin who made it is now." />
	{/if}
</div>
