<script lang="ts">
	/*
	 * The workspace's Files panel (`FilesPanel`), fed from `FilesPanelState`: beside the sidebar, or a phone's sheet. A
	 * file row shows its preview while the pointer rests on it, opens in the file dialog when pressed, and can be dragged
	 * onto the Start work composer as context.
	 */
	import { goto } from "$app/navigation";
	import { FilePeek, FilesPanel, setRefDrag, type FileTreeNode } from "@yard/shared/ui";
	import "#lib/code/highlight.css";
	import { FilePeek as FilePeekState } from "#lib/chat/file-peek.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { fileDialog } from "./file-dialog.svelte.ts";
	import { FilesPanelState, MONITORS_PAGE, type FileSubject } from "./files-panel.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		panel: FilesPanelState;
		/** `/<org>/w/<workspace>`. */
		base: string;
		variant?: "panel" | "sheet";
		onclose: () => void;
	}

	let { session, panel, base, variant = "panel", onclose }: Props = $props();

	const peek = $derived(new FilePeekState(session.workspace!.id, null));
	$effect(() => {
		const current = peek;
		return () => current.dispose();
	});
	/** The file the pointer last rested on: what the panel knows about it goes on the card. */
	let peeked = $state.raw<FileSubject | null>(null);

	function select(key: string) {
		peek.hide();
		if (key === MONITORS_PAGE) return void goto(`${base}/monitors`);
		const subject = panel.subject(key);
		if (subject) fileDialog.open(subject);
	}

	function hover(node: FileTreeNode, row: HTMLElement | null) {
		const subject = panel.subject(node.path);
		if (!row || !subject) return peek.leave();
		peeked = subject;
		peek.hoverFile(row, subject.root, subject.path);
	}

	function drag(node: FileTreeNode, event: DragEvent) {
		const subject = panel.subject(node.path);
		if (!subject) return event.preventDefault();
		const path = FilesPanelState.homeRelative(subject);
		setRefDrag(event.dataTransfer, { kind: "file", id: path, path, label: node.name });
	}

	/** A file row's pin key: its path in the workspace's home. */
	function pathOf(node: FileTreeNode): string | null {
		if (node.dir || node.note) return null;
		const subject = panel.subject(node.path);
		return subject ? FilesPanelState.homeRelative(subject) : null;
	}
	const nodes = $derived((panel.listing && !panel.nodes.length ? [] : panel.nodes).map((node) => {
		const path = pathOf(node);
		return path && session.pins.isPinned({ kind: "file", id: path, path }) ? { ...node, pinned: true } : node;
	}));
	function pin(node: FileTreeNode) {
		const path = pathOf(node);
		if (path) session.pins.toggle({ kind: "file", id: path, path, label: node.name });
	}

	const empty = $derived(panel.listing ? "Listing files…" : panel.error ? panel.error : panel.query.trim() ? "No file matches." : "No files yet.");
</script>

<FilesPanel
	{nodes}
	onpin={pin}
	selected={panel.keyOf(fileDialog.subject)}
	query={panel.query}
	onquery={(value) => (panel.query = value)}
	onselect={select}
	ontoggle={(key) => panel.toggle(key)}
	onhover={hover}
	ondragrow={drag}
	onupload={session.canEdit ? (files) => void session.files.upload(files) : undefined}
	uploading={session.files.uploading}
	{onclose}
	{empty}
	{variant}
/>

{#if peek.anchor && peek.view}
	<!-- Where the file is, said as the file dialog it opens in says it (`~/workspace/docs`). -->
	<FilePeek anchor={peek.anchor} {...peek.view} location={peeked ? FilesPanelState.location(peeked) : peek.view.location} placement="right-start" edited={peeked ? panel.edited(peeked) : undefined} refs={peeked ? panel.refs(peeked) : []} onenter={() => peek.keep()} onleave={() => peek.leave()} />
{/if}
