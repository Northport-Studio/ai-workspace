<script lang="ts">
	import { AvatarStack } from "@yard/shared/ui";
	let { count = 5, max = 3, size = 24 }: { count?: number; max?: number; size?: number } = $props();
	const names = ["Hannah Lee", "Sam Ortiz", "Alex Kim", "Priya Nair", "Jo Park", "Mia Roth", "Eli Frost", "Noor Aziz"];
	const people = $derived(names.slice(0, count).map((name, i) => ({ id: `u${i}`, name })));
</script>

<AvatarStack {people} {max} {size} />
