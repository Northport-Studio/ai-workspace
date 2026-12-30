<script lang="ts">
	import { applyModChanges } from "@yard/shared/mod";
	import { appComposer } from "#lib/composer/composer-app.ts";
	import { composerProps, ComposerState } from "#lib/composer/composer.svelte.ts";
	import ModEditor from "#lib/mods/ModEditor.svelte";
	import ModChat from "#lib/mods/editor/ModChat.svelte";
	import { ModWorkbenchState } from "#lib/mods/editor/mod-workbench.svelte.ts";
	import { ModEditorState } from "#lib/mods/mod-editor.svelte.ts";
	import { SETUP } from "./ModDetailData.ts";
	import { BUS, CHAT, EDIT_MOD } from "./ModEditorData.ts";

	/* The mod editor (O33) drawn from fixtures: nothing is fetched, nothing is sent. */
	let { state = "ready", edited = false, phone = false, empty = false }: { state?: string; edited?: boolean; phone?: boolean; empty?: boolean } = $props();

	const noop = () => {};
	const toast = noop;

	function systems() {
		const editor = new ModEditorState({ workspaceId: "ws_demo", modId: EDIT_MOD.id, toast });
		const workbench = new ModWorkbenchState({ workspaceId: "ws_demo", modId: EDIT_MOD.id, editor, toast, orgAdmin: true, host: { markdown: (text) => text } });
		const composer = new ComposerState(appComposer({ workspace: () => null, container: () => null }));
		if (state === "loading") return { editor, workbench, composer };
		editor.mod = EDIT_MOD;
		const draft = editor.draft;
		const start = draft ? applyModChanges(EDIT_MOD.files, Object.fromEntries(draft.changes.map((c) => [c.path, c.after]))) : EDIT_MOD.files;
		editor.start = start;
		editor.files = { ...start };
		editor.open = "actions/move.yaml";
		editor.loading = false;
		if (edited) {
			editor.files = { ...start, "actions/move.yaml": `${start["actions/move.yaml"]}  - { type: log, id: note, text: "moved by {by}" }\n` };
			editor.summary = "Say who moved it";
		}
		workbench.setup = SETUP;
		workbench.log = BUS;
		return { editor, workbench, composer };
	}

	const s = $derived(systems());
</script>

{#snippet chat()}
	<ModChat lines={empty ? [] : CHAT} composer={composerProps(s.composer)} fresh={empty} working={!empty && !edited} onsend={noop} />
{/snippet}

<div class="mod-editor-story" class:phone>
	<ModEditor editor={s.editor} workbench={s.workbench} modsHref="#mods" pageHref="#mod" canEdit placeName="Northport" origin="Invoice tool" {phone} {chat} onask={noop} ontest={noop} />
</div>

<style>
	.mod-editor-story {
		display: flex;
		flex-direction: column;
		align-self: stretch;
		width: 100%;
		/* The frame's height: the editor fills the shell's main area. */
		height: 700px;
		min-height: 0;
		overflow: hidden;
		background: var(--panel);
	}
	.mod-editor-story.phone {
		max-width: 390px;
		margin: 0 auto;
		border-inline: 1px solid var(--line);
	}
</style>
