<script lang="ts">
	/*
	 * An action's editor: its files at the current version, edited on a branch `edit/<slug>-<n>` and committed as a
	 * proposed version, with a test run of what is not applied yet. The workspace's chat is at the right with the action
	 * and the open file as its context.
	 */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	/** The address this page is at, read by the page slot (`[id]` in its file name is `params.id`). */
	let { params }: { params: Record<string, string | undefined> } = $props();
	import { Banner, Spinner } from "@yard/shared/ui";
	import ActionEditor from "@yard/web/lib/actions/ActionEditor.svelte";
	import { ActionEditorState } from "@yard/web/lib/actions/editor.svelte.ts";
	import { resolveActionId } from "@yard/web/lib/actions/resolve.ts";
	import { useSession } from "@yard/web/lib/state/workspace.svelte.ts";
	import PageWithChat from "@yard/web/lib/workspace/PageWithChat.svelte";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	$effect(() => untrack(() => session.setView("actions")));

	let editor = $state<ActionEditorState | null>(null);
	let missing = $state(false);

	$effect(() => {
		const slug = params.action ?? "";
		const ws = workspace.id;
		untrack(() => {
			editor = null;
			missing = false;
			void resolveActionId(ws, slug).then((id) => {
				if (!id) return void (missing = true);
				const made = new ActionEditorState({ actionId: id, base, canEdit: () => session.canEdit, toast: (text, tone, action) => session.toast(text, tone, action) });
				editor = made;
				void made.load();
			});
		});
	});

	const title = $derived(editor?.action?.title ?? "Action");
	const chips = $derived([
		...(editor?.action ? [{ id: "action", label: title }, { id: "action-folder", label: `actions/${editor.action.slug}/` }] : []),
		...(editor?.open && editor.action ? [{ id: "action-file", label: editor.open }] : []),
	]);

	function ask(path: string) {
		const chat = session.chat;
		if (chat) chat.draft = `About actions/${editor?.action?.slug ?? ""}/${path}: `;
		else session.toast("Open the chat at the right to ask about this file.");
	}
</script>

<svelte:head><title>Edit {title} · {workspace.name} · Yard</title></svelte:head>

<PageWithChat {session} title="Chat" mark={title} placeholder="Ask the agent to change this action…" {chips}>
	{#if missing}
		<div class="p-6"><Banner tone="red">This workspace has no action “{params.action}”.</Banner></div>
	{:else if !editor}
		<div class="flex flex-1 items-center justify-center p-10"><Spinner size={16} /></div>
	{:else}
		<ActionEditor {editor} {base} onask={ask} />
	{/if}
</PageWithChat>
