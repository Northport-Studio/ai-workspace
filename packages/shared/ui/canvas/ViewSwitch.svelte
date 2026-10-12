<script lang="ts" module>
	/** A file shown rendered (Markdown as a page, JSON as a tree) or as its text. */
	export type FileView = "preview" | "raw";

	const VIEWS: { id: FileView; label: string }[] = [
		{ id: "preview", label: "View" },
		{ id: "raw", label: "Raw" },
	];
</script>

<script lang="ts">
	import { cx } from "../cx.ts";

	interface Props {
		view: FileView;
		onchange: (view: FileView) => void;
		/** What the two tabs say, where "View" and "Raw" are not the words (a file being edited: Preview and Source). */
		labels?: Record<FileView, string>;
		class?: string;
	}

	let { view, onchange, labels, class: klass = "" }: Props = $props();

	let group = $state<HTMLDivElement>();

	function keydown(event: KeyboardEvent) {
		if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
		event.preventDefault();
		event.stopPropagation();
		const next = view === "preview" ? "raw" : "preview";
		onchange(next);
		group?.querySelector<HTMLButtonElement>(`[data-view="${next}"]`)?.focus();
	}
</script>

<!-- The tabs in the top right of a file: small, they share a row with its path. -->
<div bind:this={group} role="radiogroup" aria-label="How the file is shown" tabindex="-1" data-nodrag class={cx("flex flex-none gap-0.5 rounded-control bg-surface-hover p-0.5", klass)} onkeydown={keydown}>
	{#each VIEWS as item (item.id)}
		<button
			type="button"
			role="radio"
			aria-checked={view === item.id}
			tabindex={view === item.id ? 0 : -1}
			data-view={item.id}
			class={cx("min-h-6 rounded-control border-none px-2 text-small font-medium transition-colors duration-150", view === item.id ? "bg-surface text-fg" : "bg-transparent text-fg-muted hover:text-fg")}
			onclick={() => onchange(item.id)}
		>
			{labels?.[item.id] ?? item.label}
		</button>
	{/each}
</div>
