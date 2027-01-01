<script lang="ts">
	/*
	 * A spec block, opened: the whole spec in a panel along the right of the
	 * board (the whole area on a narrow one). Every Markdown block is shown
	 * and edited in place with the spec editor; pictures pasted or dropped in
	 * are uploaded like a note's. Under the text are the blocks it is about,
	 * as chips, and along the bottom the one next step: "Write spec" while it
	 * has no project, the project afterwards. Once it has a project the text
	 * edited here is the project's own spec.
	 */
	import type { BlockOf } from "@yard/shared/canvas";
	import { Button, Icon, SpecPanel } from "@yard/shared/ui";
	import type { default as RichEditor, AppendKind } from "#lib/editor/RichEditor.svelte";
	import { richEditor } from "#lib/editor/load.svelte.ts";
	const LoadedEditor = $derived(richEditor()); // ui-state: the editor, once its chunk has loaded
	import type { EditorFiles } from "#lib/editor/attachments.svelte.ts";
	import { uploadFile } from "#lib/uploads.ts";
	import type { CanvasState } from "./canvas.svelte.ts";
	import { noteDnd, noteFiles } from "./note-dnd.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"spec">;
		/** `side`: along the right of the board. `full`: the whole board area. */
		variant?: "side" | "full";
	}

	let { canvas, block, variant = "side" }: Props = $props();

	const specs = $derived(canvas.specs);
	const view = $derived(specs.view(block));
	const project = $derived(view.project);
	// The view is made again on every change of the document; what the editor is bound to is not. Derived one by one,
	// so the editor stays mounted (and keeps the caret) while its text is typed.
	const fragment = $derived(view.fragment);
	const provider = $derived(view.provider);
	const editable = $derived(view.editable);
	const container = $derived(view.container);
	const PLACEHOLDERS = { title: "Title of the spec", body: "What should be built, and why?" };
	const canWrite = $derived(!canvas.readOnly && !!canvas.host.writeSpec);
	const tab = $derived(canvas.host.sheets?.find((sheet) => sheet.docId === canvas.host.docId)?.name);
	const where = $derived(project ? `Project: ${project.title}` : tab ? `On tab ${tab}` : "On this canvas");

	let editor = $state<RichEditor>(); // ui-state: the editor component bound in the markup
	const APPEND: { kind: AppendKind; label: string }[] = [
		{ kind: "heading", label: "Add heading" },
		{ kind: "text", label: "Add text" },
		{ kind: "todo", label: "Add checklist item" },
	];

	/** Pictures of a spec that lives in a project are files of that project. */
	const files = $derived.by((): EditorFiles => {
		const base = noteFiles(canvas);
		const slug = container;
		if (!slug) return base;
		return { ...base, url: (path) => canvas.host.fileUrl(path, slug), upload: (file, onProgress) => uploadFile(canvas.host.workspaceId, file, { container: slug, onProgress }) };
	});

	/** The repositories the project would get a worktree of: the repository blocks among the linked ones that allow edits. */
	const worktrees = $derived.by(() => {
		const linked = specs.linksOf(block.id);
		const repos = linked.filter((other): other is BlockOf<"repo"> => other.type === "repo" && !canvas.repoReadOnly(other));
		return [...new Set(repos.map((repo) => repo.title.split("/").pop() || repo.title))];
	});
	const names = (list: string[]) => (list.length <= 2 ? list.join(" and ") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`);
	const sentence = $derived(
		project
			? project.closed
				? "The project is finished. This is the spec as it was when the project was closed."
				: "The spec lives in the project now. What you change here changes it there."
			: `Makes a project${worktrees.length ? ` with ${names(worktrees)} as ${worktrees.length === 1 ? "a worktree" : "worktrees"}` : ""}. Its agent completes this spec, then waits for you.`,
	);
</script>

<SpecPanel
	{variant}
	project={project ? { label: project.label, tone: project.tone } : null}
	{where}
	loading={view.loading}
	error={view.error}
	links={view.links}
	onlink={(id) => canvas.focusBlock(id)}
	onunlink={canvas.readOnly ? undefined : (id) => specs.unlink(block.id, id)}
	onpick={canvas.readOnly ? undefined : () => specs.togglePicking(block.id)}
	picking={specs.linkingFor === block.id}
	onclose={() => specs.close()}
>
	{#if fragment}
		<!-- Keyed by the text it shows: the draft and the project's spec are two documents, and an editor is bound to one. -->
		{#key fragment}
			<div class="spec-panel-doc max-w-[72ch] pl-[22px]" data-spec-editor data-spec-source={container ? "project" : "draft"}>
				{#if LoadedEditor}<LoadedEditor
					bind:this={editor}
					label="Spec"
					{fragment}
					{provider}
					user={canvas.user}
					{editable}
					{files}
					dnd={container ? null : noteDnd(canvas)}
					placeholders={editable ? PLACEHOLDERS : null}
					autofocus={specs.focusId === block.id}
					placeholder={editable ? undefined : "This spec is empty."}
				/>{/if}
			</div>
		{/key}
		{#if editable}
			<div class="flex flex-wrap gap-1.5">
				{#each APPEND as item (item.kind)}
					<Button variant="secondary" size="sm" onclick={() => editor?.append(item.kind)}><Icon name="plus" size={16} class="text-(--text-2)" />{item.label}</Button>
				{/each}
				<Button variant="secondary" size="sm" onclick={() => editor?.attach()}><Icon name="plus" size={16} class="text-(--text-2)" />Add image or file</Button>
			</div>
		{/if}
	{/if}
	{#snippet footer()}
		<div class="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
			<p class="m-0 min-w-[200px] flex-1 text-(length:--text-sm)/(--lh) text-(--text-2)" data-spec-next>{sentence}</p>
			{#if project}
				<Button variant="primary" onclick={() => canvas.host.openContainer(project.id, project.slug)}>Open project</Button>
			{:else if canWrite}
				<Button variant="secondary" title="Makes the project and starts working from this spec right away" onclick={() => canvas.host.writeSpec?.(block, specs.linksOf(block.id), "direct")}>Start work</Button>
				<Button variant="primary" onclick={() => canvas.host.writeSpec?.(block, specs.linksOf(block.id))}>Write spec</Button>
			{/if}
		</div>
	{/snippet}
</SpecPanel>

<style>
	/* The opened spec reads as a page. */
	:global(.spec-panel-doc .paper-doc) {
		font-size: 1rem;
		line-height: 1.6;
	}
	:global(.spec-panel-doc .paper-doc h1) {
		font-size: 1.5rem;
		line-height: 1.3;
	}
</style>
