<script lang="ts">
	/* "Discard unsaved changes?": asked wherever an edited file would be closed, swapped or left. */
	import { ConfirmDialog } from "@yard/shared/ui";

	interface Props {
		/** The file's name; omitted: "The open file". */
		file?: string | null;
		/** What would drop the changes: closing the file, opening another one, or leaving the page. */
		action?: "close" | "open" | "leave";
		onconfirm: () => void;
		oncancel: () => void;
	}

	let { file = null, action = "leave", onconfirm, oncancel }: Props = $props();

	const WHAT = { close: "Closing it", open: "Opening another file", leave: "Leaving" } as const;
</script>

<ConfirmDialog title="Discard unsaved changes?" body={`${file || "The open file"} has changes that are not saved. ${WHAT[action]} drops them.`} confirmLabel="Discard changes" tone="danger" {onconfirm} {oncancel} />
