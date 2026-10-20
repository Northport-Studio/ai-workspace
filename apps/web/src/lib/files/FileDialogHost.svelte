<script lang="ts">
	/*
	 * A file of the workspace or of a repository, open in the file dialog over the page: the Files page's editor
	 * (`FileEditor`) in Preview or Edit, Save, and what can be done with it while the chat, the Start work composer or a
	 * doc is open. A repository's files are read only. Mount it under `{#key}` of the file.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { ConfirmDialog, FileDialog } from "@yard/shared/ui";
	import { api, unwrap } from "#lib/api.ts";
	import FileEditor from "#lib/code/FileEditor.svelte";
	import "#lib/code/highlight.css";
	import { isImagePath, rawFileUrl, rootQuery } from "#lib/code/roots.ts";
	import { downloadUrl } from "./download.ts";
	import { WorkbenchState } from "#lib/code/workbench.svelte.ts";
	import { errorText } from "#lib/state/nav.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { fileTargets, fileUses, kindLabel, openNow } from "./file-dialog.svelte.ts";
	import { FilesPanelState, type FileSubject } from "./files-panel.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		subject: FileSubject;
		/** What the panel knows about the file (where it is, who made it, what refers to it). */
		panel: FilesPanelState;
		onclose: () => void;
	}

	let { session, subject, panel, onclose }: Props = $props();

	const workspaceId = $derived(session.workspace!.id);
	const root = $derived(subject.root);
	const bench = untrack(() => new WorkbenchState({ workspaceId: session.workspace!.id, root: subject.root, toast: (text, tone) => session.toast(text, tone), onconflict: (id) => session.openConflict(id) }));
	$effect(() => untrack(() => bench.open(subject.path)));

	const name = $derived(subject.path.split("/").pop() ?? subject.path);
	const file = $derived(bench.file);
	/** A repository's files are never written here; neither is anything while the runner is away or by a viewer. */
	const editable = $derived(root.scope !== "repo" && session.canEdit && session.runnerOnline && file?.kind === "text");
	let mode = $state<"preview" | "edit">("preview");
	const locked = $derived(!editable || mode !== "edit");

	const targets = $derived(fileTargets(session));
	const homePath = $derived(FilesPanelState.homeRelative(subject));
	const uses = $derived(fileUses(targets, { chat: true, composer: true, doc: true }));
	const made = $derived(panel.edited(subject));
	const facts = $derived({ where: panel.where(subject), edited: [made, bench.dirty ? "now by you" : null].filter(Boolean).join(" · ") || undefined, refs: panel.refs(subject), openNow: openNow(targets) });

	async function addToDoc() {
		const board = session.library?.library;
		if (!board?.current) return;
		try {
			// A repository's file is copied into the workspace's uploads first: a doc places files of the workspace.
			const path = root.scope === "workspace" ? subject.path : (await unwrap(api.POST("/v1/workspaces/{ws}/fs/transfer", { params: { path: { ws: workspaceId } }, body: { from: { ...rootQuery(root), path: subject.path }, to: { scope: "workspace" }, dir: "uploads", move: false } }))).path;
			const block = board.canvas.addFileBlock({ path, image: isImagePath(path), size: file?.size });
			if (block && board.place([block.id])) session.toast(`Placed ${name} in ${board.current.title || "the doc"}.`);
		} catch (err) {
			session.toast(errorText(err), "error");
		}
	}

	function use(id: string) {
		if (id === "chat") targets.chat?.controller.addPaths([{ name, path: homePath }]);
		else if (id === "composer") session.work?.mentionFile(homePath);
		else if (id === "doc") return void addToDoc();
		session.toast(`Attached ${name} to ${id === "chat" ? `the chat “${targets.chat?.name ?? ""}”` : "the composer"}.`);
	}

	/** Closing with unsaved edits asks first. */
	let leaving = $state<(() => void) | null>(null);
	function guard(then: () => void) {
		if (bench.dirty) leaving = then;
		else then();
	}
</script>

<FileDialog
	{name}
	location={FilesPanelState.location(subject)}
	kind={root.scope === "repo" ? `${kindLabel(subject.path)} · read-only` : kindLabel(subject.path)}
	{mode}
	onmode={editable ? (next) => (mode = next) : undefined}
	dirty={bench.dirty}
	saving={bench.saving}
	onsave={editable ? () => void bench.save() : undefined}
	onbeside={() => guard(() => (onclose(), void goto(session.files.fileHref(root, subject.path))))}
	more={[{ id: "reload", label: "Load from disk", icon: "refresh" }]}
	onmore={(id) => id === "reload" && guard(() => bench.reload())}
	onclose={() => guard(onclose)}
	{facts}
	{uses}
	onuse={use}
	oncopy={() => void session.files.copyPath(root, subject.path)}
	download={{ href: downloadUrl(rawFileUrl(workspaceId, root, subject.path)), name }}
>
	{#if bench.stale}
		<p class="m-0 flex-none border-b border-line bg-surface-hover px-4 py-1.5 text-small text-warn-text" data-file-dialog-stale>This file changed on disk while you were editing it. Saving overwrites that change.</p>
	{/if}
	<FileEditor {bench} {workspaceId} {root} {locked} view={mode === "edit" ? "raw" : "preview"} />
</FileDialog>

{#if leaving}
	<ConfirmDialog
		title="Discard unsaved changes?"
		body={`${name} has changes that are not saved. Closing it drops them.`}
		confirmLabel="Discard changes"
		tone="danger"
		onconfirm={() => {
			const then = leaving;
			leaving = null;
			then?.();
		}}
		oncancel={() => (leaving = null)}
	/>
{/if}
