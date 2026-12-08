<script lang="ts">
	import { Picker, Popover, portal, referenceRows } from "@yard/shared/ui";
	import type { PickerOpen } from "./editor-menus.svelte.ts";
	import type { EditorReferences, ReferenceOption } from "./references.svelte.ts";

	interface Props {
		/** The open picker: its scope, the scopes it came through, and where it hangs (viewport px). */
		picker: PickerOpen;
		references: EditorReferences;
		options: ReferenceOption[];
		query: string;
		/** The row highlighted. */
		active: string | null;
		/** The option being inserted. */
		busy: string | null;
		onback: () => void;
		onquery: (value: string) => void;
		onactive: (id: string) => void;
		onchoose: (id: string) => void;
		onclose: () => void;
	}

	let { picker, references, options, query, active, busy, onback, onquery, onactive, onchoose, onclose }: Props = $props();

	let anchor = $state<HTMLSpanElement>(); // ui-state: the reference picker's anchor element

	const scope = $derived(picker.scope);
	const said = $derived(references.prompt?.(scope) ?? (scope === "repo" ? { label: "Mention a repository", placeholder: "Search repositories…", empty: "No repository is attached to this project." } : { label: "Reference a block", placeholder: "Search blocks…", empty: "There is nothing on the canvas to reference yet." }));
	const back = $derived(picker.trail.at(-1));
</script>

<!-- Where the picker hangs: the caret, or the block handle. -->
<span bind:this={anchor} use:portal class="pointer-events-none fixed h-px w-px" style="left:{picker.left}px;top:{picker.top}px" aria-hidden="true"></span>
{#if anchor}
	<Popover {anchor} placement="bottom-start" width={300} padding={0} gap={6} label={said.label} {onclose}>
		<div data-nodrag="1" data-reference-menu={scope}>
			<Picker
				inline
				search
				focusSearch
				label="Matches"
				items={referenceRows(options)}
				{query}
				activeId={active}
				loading={references.loading}
				busyId={busy}
				placeholder={said.placeholder}
				empty={query.trim() ? `Nothing matches “${query.trim()}”.` : said.empty}
				back={back ? (references.prompt?.(back)?.label ?? "Back") : undefined}
				{onback}
				{onquery}
				{onactive}
				onchange={onchoose}
				{onclose}
				data={{ "data-reference-picker": "" }}
			/>
		</div>
	</Popover>
{/if}
