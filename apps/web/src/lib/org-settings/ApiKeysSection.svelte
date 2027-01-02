<script lang="ts">
	/* Settings › API keys, the org's part: keys that act for the organization. Only admins are shown it. */
	import ApiKeysPanel from "#lib/settings/ApiKeysPanel.svelte";
	import type { OrgState } from "#lib/state/orgs.svelte.ts";
	import { apiKeysSection } from "./api-keys-section.svelte.ts";

	interface Props {
		orgState: OrgState;
	}

	let { orgState }: Props = $props();

	const { keys } = apiKeysSection(() => orgState);
</script>

<div class="flex w-full min-w-0 flex-col gap-3">
	<ApiKeysPanel {keys} kind="organization" title="{orgState.org?.name ?? 'The org'}'s keys" hint="Each acts as a member or an admin" />
</div>
