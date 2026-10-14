<script lang="ts">
	import { cx } from "../cx.ts";
	import { kindTone, TONE_CLASS, type ReviewTone } from "./review-ui.ts";

	interface Props {
		/** The word shown: a change's kind ("Behaviour changed"), a setup tag ("New env"), a proof ("Proof holds"). */
		label: string;
		/** Defaults to the kind's own tone. */
		tone?: ReviewTone;
	}

	let { label, tone }: Props = $props();
</script>

<!-- A status as a word on a tinted chip: the colour repeats what the word says. -->
<span class={cx("inline-flex min-h-6 max-w-full items-center rounded-control px-1.5 text-small", TONE_CLASS[tone ?? kindTone(label)])} data-review-kind={label}>{label}</span>
