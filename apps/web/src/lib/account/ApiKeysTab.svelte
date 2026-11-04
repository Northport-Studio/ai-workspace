<script lang="ts">
	import ApiKeysPanel from "#lib/settings/ApiKeysPanel.svelte";
	import { apiKeysTab } from "./api-keys-tab.svelte.ts";

	const { keys } = apiKeysTab();
</script>

<ApiKeysPanel {keys} kind="personal" description="Keys for scripts, CI and the yard CLI to call the API as you. A key never does more than you can, and never changes keys, passwords or sign-ins." />
