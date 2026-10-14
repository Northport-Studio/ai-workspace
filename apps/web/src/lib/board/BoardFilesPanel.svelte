<script lang="ts">
	/*
	 * The open board's files (`BoardFiles`), fed from the board on screen: a panel at the right of its doc page, its
	 * Uploads page and a prototype's page, or a phone's bottom sheet.
	 */
	import { BoardFiles } from "@yard/shared/ui";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { boardFilesProps } from "./nav-props.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		variant?: "panel" | "sheet";
		onclose?: () => void;
		/** A file was opened from it (a phone's sheet closes). */
		onopened?: () => void;
	}

	let { session, variant = "panel", onclose, onopened }: Props = $props();
	const screen = $derived(session.board);
	const files = $derived(screen ? boardFilesProps(screen) : null);
</script>

{#if files}
	<BoardFiles {...files} {variant} {onclose} onfileopen={(id) => (files.onfileopen(id), onopened?.())} onuploads={() => (files.onuploads(), onopened?.())} />
{/if}
