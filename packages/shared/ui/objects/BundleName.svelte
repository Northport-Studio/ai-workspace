<script lang="ts">
	import type { HTMLAttributes } from "svelte/elements";
	import Icon from "../Icon.svelte";
	import { BUNDLE_KINDS, type BundleType } from "./types.ts";

	/** A bundle's file name with its kind's icon and extension (Pane's `.p-bundle`). */
	interface Props extends Omit<HTMLAttributes<HTMLSpanElement>, "class"> {
		type: BundleType;
		name: string;
		class?: string;
	}

	let { type, name, class: klass = "", ...rest }: Props = $props();
	const kind = $derived(BUNDLE_KINDS[type]);
</script>

<span {...rest} class={["p-bundle", klass]} data-type={type}
	><Icon name={kind.icon} class="p-i sm" /><span class="p-bundle-name">{name}</span><span class="p-ext">{kind.ext}</span></span
>
