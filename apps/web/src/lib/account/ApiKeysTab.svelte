<script lang="ts">
	import ApiKeysPanel from "#lib/settings/ApiKeysPanel.svelte";
	import { apiKeysTab } from "./api-keys-tab.svelte.ts";

	const { keys } = apiKeysTab();
</script>

<ApiKeysPanel {keys} kind="personal" title="Your keys" hint="For scripts, CI and the yard CLI" />
