<script lang="ts">
	import { Button } from "@horus/shared/ui";
	import { copyText } from "#lib/state/nav.ts";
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

<div class="flex flex-col gap-[7px] rounded-[10px] border border-accent/35 bg-accent/8 p-[10px]" data-one-time-link>
	<div class="flex items-center gap-[8px]">
		<code class="min-w-0 flex-1 select-all truncate rounded-[7px] bg-input px-[10px] py-[8px] font-mono text-[12px] text-fg" title={url}>{url}</code>
		<Button variant="soft" size="sm" onclick={copy}>Copy</Button>
		<Button variant="ghost" size="sm" onclick={() => ondismiss()}>Done</Button>
	</div>
	<span class="text-[11.5px] text-fg-4">This link is shown once.</span>
</div>
