import { onMount } from "svelte";
import { ApiKeysState } from "#lib/state/api-keys.svelte.ts";
import { auth } from "#lib/state/auth.svelte.ts";

/** Account → API keys: the signed-in person's own keys. Call while the tab starts. */
export function apiKeysTab() {
	const keys = new ApiKeysState(() => ({ kind: "user", canAdmin: auth.user?.isAdmin ?? false }));
	onMount(() => void keys.load());
	return { keys };
}
