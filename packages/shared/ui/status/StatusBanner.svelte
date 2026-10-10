<script lang="ts">
	import { type ComponentState, formatDateTime, OVERALL, overallView, TONE_ICON } from "../../src/status/index.ts";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		/** The page's overall state; with `components`, a partial outage is told apart from a major one. */
		state: ComponentState;
		components?: { state: ComponentState }[];
		/** When the answer was made, shown under the sentence. */
		updatedAt?: string;
		class?: string;
	}

	let { state, components, updatedAt, class: klass = "" }: Props = $props();

	const view = $derived(components ? overallView(components) : OVERALL[state]);
	const TONE = { ok: "bg-ok-bg text-ok-text", warn: "bg-warn-bg text-warn-text", danger: "bg-danger-bg text-danger-text", info: "bg-info-bg text-info-text", neutral: "bg-surface-hover text-fg-muted" } as const;
</script>

<!-- The sentence at the top of a public status page: a word with its tone, never a colour alone. -->
<div class={cx("flex flex-col gap-1 rounded-panel px-5 py-4", TONE[view.tone], klass)} role="status" data-status={view.tone}>
	<strong class="flex items-center gap-2.5 text-body font-semibold sm:text-h3"><Icon name={TONE_ICON[view.tone]} size={22} />{view.label}</strong>
	{#if updatedAt}<span class="text-small">Updated <time datetime={updatedAt}>{formatDateTime(updatedAt)}</time></span>{/if}
</div>
