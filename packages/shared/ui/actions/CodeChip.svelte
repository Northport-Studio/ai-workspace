<script lang="ts">
	/* A path, a tool or a secret name on a step: mono, in a quiet chip; what a step writes is in the info colour. */
	import { cx } from "../cx.ts";

	let { text, writes = false, class: klass = "" }: { text: string; writes?: boolean; class?: string } = $props();
</script>

<code class={cx("inline-block max-w-full truncate rounded-control px-1.5 py-0.5 align-middle font-mono text-small", writes ? "bg-info-bg text-info-text" : "border border-line bg-bg-subtle text-fg", klass)} title={text}>{text}</code>
