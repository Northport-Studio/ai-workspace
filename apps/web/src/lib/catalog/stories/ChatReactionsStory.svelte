<script lang="ts">
	import { ReactionBar } from "@yard/shared/ui";

	interface Props {
		count: number;
		mine: boolean;
	}

	let { count, mine }: Props = $props();
	const reactions = $derived(
		[
			{ emoji: "👍", count: 3, mine },
			{ emoji: "🎉", count: 1, mine: false },
			{ emoji: "👀", count: 2, mine: false },
		].slice(0, count),
	);
</script>

<ReactionBar {reactions} onreact={() => {}} onadd={() => {}} />
