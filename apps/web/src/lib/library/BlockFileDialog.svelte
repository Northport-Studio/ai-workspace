<script lang="ts">
	/*
	 * A file of the library (`library.shown`: opened from a doc, Uploads, a chat or a prototype's page) in the file dialog,
	 * over the page it was opened on, which stays as it was: the file itself (`FilePreviewPane`), what it is, where it
	 * is placed, and "Use it:" with the chat, the Start work composer and the doc that are open. "Add to this doc" places
	 * it in the open doc.
	 */
	import { noteFilePath, type Block } from "@yard/shared/canvas";
	import { FileDialog, type FileReference } from "@yard/shared/ui";
	import { downloadUrl } from "#lib/files/download.ts";
	import { fileTargets, fileUses, openNow } from "#lib/files/file-dialog.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { formatBytes, type LibraryState } from "./library.svelte.ts";
	import FilePreviewPane from "./FilePreviewPane.svelte";

	interface Props {
		session: WorkspaceSession;
		library: LibraryState;
		/** Places the block in the open doc; absent where no doc can take it. */
		oninsert?: (blockId: string) => void;
	}

	let { session, library, oninsert }: Props = $props();

	const block = $derived(library.shown ? library.canvas.byId.get(library.shown) : undefined);

	const KIND: Partial<Record<Block["type"], string>> = { image: "Image", note: "Note", link: "Link", code: "Code", prototype: "Prototype", spec: "Spec" };
	const kindOf = (b: Block): string => (b.type === "file" ? ((b.title || b.file).split(".").pop() ?? "File").toUpperCase() : (KIND[b.type] ?? "Block"));
	/** The file in the workspace that the block shows, where it has one. */
	const pathOf = (b: Block): string | null => (b.type === "image" || b.type === "file" ? b.file || null : b.type === "note" || b.type === "spec" ? noteFilePath(b) : null);
</script>

{#if block}
	{@const path = pathOf(block)}
	{@const name = library.titleOf(block)}
	{@const kind = kindOf(block)}
	{@const by = block.byId === session.user.id ? "you" : (block.by ?? "someone")}
	{@const placed = library.placedIn(block.id)}
	{@const targets = fileTargets(session)}
	{@const refs = placed.map((doc): FileReference => ({ id: doc.id, label: doc.title || "Untitled", icon: "file-text" }))}
	{@const folder = block.filed === false ? "Uploads" : (block.folder ?? library.groups.find((g) => g.blocks.some((b) => b.id === block.id))?.label ?? "")}
	<FileDialog
		{name}
		location={path ? `~/workspace/${path.slice(0, Math.max(0, path.lastIndexOf("/")))}`.replace(/\/$/, "") : library.host.homeName()}
		kind={[kind, block.type === "file" ? formatBytes(block.size) : ""].filter(Boolean).join(" · ")}
		mode="preview"
		onclose={() => library.closeFile()}
		facts={{ where: [`${library.host.homeName()} library`, folder].filter(Boolean).join(" · "), edited: `${block.filed === false ? "uploaded" : "added"} by ${by}${block.createdAt ? `, ${relativeTime(block.createdAt)}` : ""}`, refs, openNow: openNow(targets) }}
		uses={fileUses(targets, { chat: !!path, composer: true, doc: !!oninsert && !library.readOnly })}
		onuse={(id) => {
			if (id === "doc") return oninsert?.(block.id);
			if (id === "chat" && path) targets.chat?.controller.addPaths([{ name, path }]);
			else if (id === "composer") {
				if (path) session.work?.mentionFile(path);
				else session.work?.add({ kind: "block", id: block.id, label: name, sheetId: library.host.homeId(), blockType: block.type });
			}
			session.toast(`Attached ${name} to ${id === "chat" ? `the chat “${targets.chat?.name ?? ""}”` : "the composer"}.`);
		}}
		oncopy={path ? () => void session.files.copyPath({ scope: "workspace" }, path) : undefined}
		download={path && (block.type === "image" || block.type === "file") ? { href: downloadUrl(session.fileUrl(path)), name } : undefined}
	>
		<FilePreviewPane canvas={library.canvas} {block} fileUrl={(file) => session.fileUrl(file)} kindLabel={kind} readOnly={library.readOnly} title={library.titleOf(block)} />
	</FileDialog>
{/if}
