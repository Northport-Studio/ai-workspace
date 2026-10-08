<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";

	interface Props {
		label: string;
		hint?: string;
		error?: string | null;
		/** `id` of the control inside, so clicking the label focuses it. */
		for?: string;
		class?: string;
		/** The control(s): a Select, a row of option cards, a field with a button. */
		children: Snippet;
	}

	let { label, hint, error = null, for: htmlFor, class: klass = "", children }: Props = $props();

	const uid = $props.id();
</script>

<div role="group" aria-labelledby="{uid}-label" class={cx("flex flex-col gap-[7px] text-small text-fg-muted", klass)}>
	{#if htmlFor}<label id="{uid}-label" for={htmlFor}>{label}</label>{:else}<span id="{uid}-label">{label}</span>{/if}
	{@render children()}
	{#if error}<span class="text-small text-danger-text" role="alert">{error}</span>{:else if hint}<span class="text-small text-fg-muted">{hint}</span>{/if}
</div>
