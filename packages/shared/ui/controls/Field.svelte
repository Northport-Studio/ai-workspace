<script lang="ts">
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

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

<div role="group" aria-labelledby="{uid}-label" class={cx("flex flex-col gap-1.5 text-small text-fg", klass)}>
	{#if htmlFor}<label id="{uid}-label" for={htmlFor} class="font-medium">{label}</label>{:else}<span id="{uid}-label" class="font-medium">{label}</span>{/if}
	{@render children()}
	{#if error}<span class="flex items-start gap-1.5 text-small text-danger-text" role="alert"><Icon name="circle-alert" size={16} class="mt-0.5 flex-none" />{error}</span>{:else if hint}<span class="text-small text-fg-muted">{hint}</span>{/if}
</div>
