<script lang="ts">
	/*
	 * View / Raw (F52, Pane's `.p-seg`): the object as its app draws it, or its files as they are on disk. Mod+Shift+R
	 * switches too; the keys show in the Raw button's title.
	 */
	import type { HTMLAttributes } from "svelte/elements";
	import { cx } from "../cx.ts";
	import { platformKeys } from "../keys.ts";
	import Icon from "../Icon.svelte";

	interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "class" | "onchange"> {
		raw: boolean;
		/** The keys for Raw ("⇧⌘R"). */
		keys?: string;
		disabled?: boolean;
		onchange: (raw: boolean) => void;
		class?: string;
	}

	let { raw, keys, disabled = false, onchange, class: klass = "", ...rest }: Props = $props();
</script>

<div {...rest} class={cx("p-seg", klass)} role="group" aria-label="View or raw">
	<button type="button" aria-pressed={!raw} {disabled} onclick={() => onchange(false)}><Icon name="eye" class="p-i sm" />View</button>
	<button type="button" aria-pressed={raw} {disabled} title={keys ? `Raw (${platformKeys(keys)})` : "Raw"} onclick={() => onchange(true)}><Icon name="code" class="p-i sm" />Raw</button>
</div>
