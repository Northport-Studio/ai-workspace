<script lang="ts">
	import { ThreadSummary } from "@yard/shared/ui";

	interface Props {
		replies: number;
		last: string;
		open: boolean;
	}

	let { replies, last, open }: Props = $props();
	const PEOPLE = [
		{ id: "u2", name: "Hannah Lee" },
		{ id: "u1", name: "Alex Moreno" },
		{ id: "u3", name: "Sam Okafor" },
	];
</script>

<ThreadSummary {replies} last={last || null} people={PEOPLE.slice(0, Math.min(replies, 3))} href="#thread" {open} />
