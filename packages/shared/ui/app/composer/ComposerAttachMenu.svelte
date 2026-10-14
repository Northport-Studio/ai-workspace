<script lang="ts" module>
	import type { IconName } from "../../icons.ts";

	/** One place the paperclip attaches from: this device, a workspace file (@), a board, a repository, a screenshot, a link. */
	export interface ComposerAttachSource {
		id: string;
		label: string;
		icon: IconName;
		/** Said at the right of its row, lighter: "@". */
		hint?: string;
		run: () => void;
	}
</script>

<script lang="ts">
	/* The paperclip's menu: every place a composer attaches from, the same in both variants. */
	import Icon from "../../Icon.svelte";
	import Menu from "../../controls/Menu.svelte";
	import MenuItem from "../../controls/MenuItem.svelte";

	interface Props {
		anchor: HTMLElement | null;
		sources: ComposerAttachSource[];
		onclose: () => void;
	}

	let { anchor, sources, onclose }: Props = $props();
</script>

<Menu {anchor} placement="top-start" width={248} label="Attach" {onclose}>
	{#each sources as source (source.id)}
		<MenuItem onselect={() => (onclose(), source.run())}>
			{#snippet leading()}<Icon name={source.icon} size={16} class="flex-none text-fg-muted" />{/snippet}
			<span class="flex min-w-0 flex-1 items-center gap-2" data-attach-from={source.id}><span class="min-w-0 flex-1 truncate">{source.label}</span>{#if source.hint}<span class="flex-none text-fg-muted">{source.hint}</span>{/if}</span>
		</MenuItem>
	{/each}
	<p class="m-0 px-3 pb-1 pt-1.5 text-small text-fg-muted">Up to 50 MB each. Paste or drop files on the box too.</p>
</Menu>
