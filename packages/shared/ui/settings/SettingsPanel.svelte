<script lang="ts">
	import type { Snippet } from "svelte";
	import type { HTMLAttributes } from "svelte/elements";
	import { cx } from "../cx.ts";

	interface Props extends Omit<HTMLAttributes<HTMLElement>, "class" | "children"> {
		/** `padded`: a form or a block of controls. `list`: rows divided by lines (each row brings its own `border-t`). */
		variant?: "padded" | "list";
		/** `ul` for a list of items. */
		as?: "div" | "ul";
		class?: string;
		children: Snippet;
	}

	let { variant = "padded", as = "div", class: klass = "", children, ...rest }: Props = $props();
</script>

<!-- A bordered group on an organization settings page. -->
<svelte:element this={as} {...rest} class={cx("flex flex-col rounded-[12px] border border-line bg-surface-2", variant === "padded" ? "gap-[12px] p-[14px]" : "m-0 list-none px-[13px] py-[4px]", klass)}>{@render children()}</svelte:element>
