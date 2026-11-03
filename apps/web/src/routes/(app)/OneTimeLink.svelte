<script lang="ts">
	import { Button } from "@yard/shared/ui";
	import { copyText } from "#lib/format/nav.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	interface Props {
		/** The invite URL. The API returns it once; it cannot be fetched again. */
		url: string;
		ondismiss: () => void;
	}

	let { url, ondismiss }: Props = $props();

	async function copy() {
		if (await copyText(url)) toasts.show("Invite link copied");
		else toasts.show("Copy failed. Select the link and copy it by hand.", "error");
	}
</script>

<div class="flex flex-col gap-[7px] rounded-panel border border-accent-text bg-accent-subtle p-[10px]" data-one-time-link>
	<div class="flex items-center gap-[8px]">
		<code class="min-w-0 flex-1 select-all truncate rounded-control bg-bg px-[10px] py-[8px] font-mono text-small text-fg" title={url}>{url}</code>
		<Button variant="secondary" size="sm" onclick={copy}>Copy</Button>
		<Button variant="ghost" size="sm" onclick={() => ondismiss()}>Done</Button>
	</div>
	<span class="text-small text-fg-muted">This link is shown once.</span>
</div>
