<script lang="ts">
	import { Picker, portal, referenceRows } from "@yard/shared/ui";
	import type { MentionOpen } from "./editor-menus.svelte.ts";
	import type { ReferenceOption } from "./reference-shown.ts";

	interface Props {
		/** Where the "@…" is and what was typed after the "@". */
		at: MentionOpen;
		options: ReferenceOption[];
		/** The row highlighted. */
		index: number;
		loading?: boolean;
		/** The option being inserted. */
		busy: string | null;
		onindex: (index: number) => void;
		onchoose: (option: ReferenceOption | undefined) => void;
	}

	let { at, options, index, loading, busy, onindex, onchoose }: Props = $props();

	let panel = $state<HTMLDivElement>(); // ui-state: the mention list's element

	// The arrows can walk past what fits: the chosen row stays in view.
	$effect(() => {
		const row = index;
		panel?.querySelectorAll("[role='option']")[row]?.scrollIntoView({ block: "nearest" });
	});
</script>

<!-- The editor keeps focus: what is typed after the "@" is the search; arrows, Enter and Escape are read there. -->
<div
	use:portal
	bind:this={panel}
	data-nodrag="1"
	data-reference-menu="any"
	class="fixed z-[60] w-[300px] max-w-[calc(100vw-16px)] overflow-hidden rounded-(--r-3) border border-line-strong bg-(--panel) text-fg shadow-overlay"
	style="left:{Math.max(8, Math.min(at.left, window.innerWidth - 308))}px;{at.top + 300 > window.innerHeight && at.top > 320 ? `bottom:${window.innerHeight - at.top + 28}px` : `top:${at.top + 6}px`}"
	role="presentation"
	onmousedown={(event) => event.preventDefault()}
>
	<Picker
		inline
		label="Matches"
		items={referenceRows(options)}
		query={at.query}
		activeId={options[Math.min(index, options.length - 1)]?.id ?? null}
		{loading}
		busyId={busy}
		empty={at.query.trim() ? `Nothing matches “${at.query.trim()}”.` : "Nothing to reference yet."}
		onquery={() => {}}
		onactive={(id) => onindex(Math.max(0, options.findIndex((option) => option.id === id)))}
		onchange={(id) => onchoose(options.find((option) => option.id === id))}
		data={{ "data-reference-picker": "" }}
	/>
</div>
