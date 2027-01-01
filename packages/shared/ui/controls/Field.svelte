<script lang="ts">
	import type { Snippet } from "svelte";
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

<!-- Pane's `.p-field` stack (label, the control, hint or error) around any control. -->
<div role="group" aria-labelledby="{uid}-label" class={["p-field", klass]}>
	{#if htmlFor}<label id="{uid}-label" for={htmlFor} class="p-field-label">{label}</label>{:else}<span id="{uid}-label" class="p-field-label">{label}</span>{/if}
	{@render children()}
	{#if error}<span class="p-field-error" role="alert"><Icon name="circle-alert" size="sm" class="p-i" />{error}</span>{:else if hint}<span class="p-field-hint">{hint}</span>{/if}
</div>
