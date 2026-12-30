<script lang="ts">
	import { Button } from "@yard/shared/ui";

	interface Props {
		/** The invite URL. The API returns it once; it cannot be fetched again. */
		url: string;
		/** Copy pressed: the host copies it and says so (`copyInviteLink`). */
		oncopy: () => void;
		ondismiss: () => void;
	}

	let { url, oncopy, ondismiss }: Props = $props();
</script>

<div class="flex flex-col gap-[7px] rounded-(--r-3) border border-accent-text bg-accent-subtle p-[10px]" data-one-time-link>
	<div class="flex items-center gap-[8px]">
		<code class="min-w-0 flex-1 select-all truncate rounded-(--r-2) bg-bg px-[10px] py-[8px] font-mono text-(length:--text-sm)/(--lh) text-fg" title={url}>{url}</code>
		<Button variant="secondary" size="sm" onclick={() => oncopy()}>Copy</Button>
		<Button variant="ghost" size="sm" onclick={() => ondismiss()}>Done</Button>
	</div>
	<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">This link is shown once.</span>
</div>
