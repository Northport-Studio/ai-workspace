<script lang="ts">
	import type { HTMLAttributes } from "svelte/elements";
	import type { Hue } from "./types.ts";

	/** A project's key with its colour dot (Pane's `.p-proj`). */
	interface Props extends Omit<HTMLAttributes<HTMLSpanElement>, "class"> {
		key: string;
		hue: Hue;
		/** The project's full name, as the tooltip. */
		name?: string;
		class?: string;
	}

	let { key, hue, name, class: klass = "", ...rest }: Props = $props();
</script>

<span title={name} {...rest} class={["p-proj", klass]}><span class="p-pdot p-hue{hue}" aria-hidden="true"></span>{key}</span>
