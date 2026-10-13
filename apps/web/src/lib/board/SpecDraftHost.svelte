<script lang="ts">
	/* "Write a spec from what is picked", over a board's page while the composer has it open. */
	import { WriteSpecDialog } from "@yard/shared/ui";
	import RichEditor from "#lib/editor/RichEditor.svelte";
	import type { EditorFiles } from "#lib/editor/attachments.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { BoardState } from "./board.svelte.ts";
	import type { DocComposerState } from "./composer.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		board: BoardState;
		composer: DocComposerState;
		files: EditorFiles;
	}

	let { session, board, composer, files }: Props = $props();
	const writing = $derived(composer.specDraft);
</script>

{#if writing}
	<WriteSpecDialog
		board={board.host.boardName()}
		sources={writing.sources}
		ontoggle={(id) => writing.toggle(id)}
		ontogglescreen={(source, screen) => writing.toggleScreen(source, screen)}
		onexpand={(id) => writing.expand(id)}
		line={writing.line}
		writing={writing.writing}
		file={writing.file}
		onedit={() => {
			const id = writing.specId;
			composer.closeSpec();
			if (id) board.canvas.specs.open(id);
		}}
		oncreate={() => {
			const spec = writing.spec;
			const links = writing.links;
			composer.closeSpec();
			if (spec) session.writeSpec(spec, links);
		}}
		createDisabled={!writing.spec || board.readOnly}
		onclose={() => composer.closeSpec()}
	>
		{#snippet draft()}
			{#if composer.specDraft?.fragment}
				{#key composer.specDraft.specId}
					<div class="spec-panel-doc" data-spec-draft-text>
						<RichEditor fragment={composer.specDraft.fragment} provider={board.canvas.provider} user={board.canvas.user} editable={false} label="Spec draft" {files} />
					</div>
				{/key}
			{:else}
				<p class="m-0 text-small text-fg-muted">Saving the spec…</p>
			{/if}
		{/snippet}
	</WriteSpecDialog>
{/if}
