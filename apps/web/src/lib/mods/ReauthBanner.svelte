<script lang="ts">
	/*
	 * Needs more access: a change of the mod asked each member for a key of their own or a sign-in with more scopes.
	 * Each member gives it again with Re-authorise mine. Shown on setup and on the
	 * Keys tab; nothing shows while nothing waits.
	 */
	import type { ModReauthDto } from "@yard/shared/contract";
	import { Button, Status } from "@yard/shared/ui";
	import { reauthCount, reauthText } from "./reauth.svelte.ts";

	interface Props {
		reauth: ModReauthDto | null;
		busy?: boolean;
		onreauth: () => void;
	}
	let { reauth, busy = false, onreauth }: Props = $props();
	const count = $derived(reauth ? reauthCount(reauth) : null);
</script>

{#if reauth?.asks.length}
	<div data-mod-reauth={reauth.mine.length ? "mine" : "done"}>
		<Status variant="banner" tone={reauth.mine.length ? "warn" : "info"} label="Needs more access">
			<span class="block">A change asks for {reauth.asks.map(reauthText).join(", ")}. Runs use each member's own, so each member gives theirs once.</span>
			<span class="mt-2 flex flex-wrap items-center gap-3">
				{#if reauth.mine.length}
					<Button size="sm" variant="primary" loading={busy} onclick={onreauth}>Re-authorise mine</Button>
				{:else}
					<Status tone="ok" label="Yours is done" />
				{/if}
				{#if count}<span class="text-(--text-2)">{count}</span>{/if}
			</span>
		</Status>
	</div>
{/if}
