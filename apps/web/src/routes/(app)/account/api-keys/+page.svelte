<script lang="ts">
	import { onMount } from "svelte";
	import { auth } from "#lib/state/auth.svelte.ts";
	import { ApiKeysState } from "#lib/state/api-keys.svelte.ts";
	import ApiKeysPanel from "#lib/settings/ApiKeysPanel.svelte";

	const keys = new ApiKeysState(() => ({ kind: "user", canAdmin: auth.user?.isAdmin ?? false }));
	onMount(() => void keys.load());
</script>

<svelte:head><title>API keys · Account · Yard</title></svelte:head>

<ApiKeysPanel {keys} kind="personal" description="Keys for scripts, CI and the yard CLI to call the API as you. A key never does more than you can, and never changes keys, passwords or sign-ins." />
