<script lang="ts" module>
	/** One collapsible section of an inspector. */
	export interface InspectorSection {
		id: string;
		title: string;
		open?: boolean;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";

	interface Props {
		sections: InspectorSection[];
		onToggle?: (id: string, open: boolean) => void;
		/** One body per section (`section(id)`): a `KeyValue` normally. */
		section: Snippet<[string]>;
		class?: string;
	}

	let { sections, onToggle, section, class: klass = "" }: Props = $props();
</script>

<div class="p-inspector text-(length:--text-md)/(--lh) {klass}">
	{#each sections as s (s.id)}
		<details class="p-inspector-sec" open={s.open ?? true} ontoggle={(e) => onToggle?.(s.id, (e.currentTarget as HTMLDetailsElement).open)}>
			<summary><Icon name="chevron-right" size={14} class="p-i" />{s.title}</summary>
			{@render section(s.id)}
		</details>
	{/each}
</div>
