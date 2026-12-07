<script lang="ts">
	/*
	 * Make or change a mod with AI (prototype "mod-editor"): the mod's files with its newest draft, edited by hand or by
	 * the agent, and the drafts to review. The chat at the right is the mod's project, "Mod: <id>" (made by Make a mod, or
	 * by the first question asked here); the agent sends each change with `yard mod draft`, and it shows here.
	 */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { hub } from "#lib/realtime/hub.ts";
	import ModEditor from "#lib/mods/ModEditor.svelte";
	import { changeModMessage, modChatTitle } from "#lib/mods/make-mod.ts";
	import { ModEditorState } from "#lib/mods/mod-editor.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import PageWithChat from "#lib/workspace/PageWithChat.svelte";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const modId = $derived(page.params.mod ?? "");
	$effect(() => untrack(() => session.setView("mods")));

	const editor = $derived(new ModEditorState({ workspaceId: workspace.id, modId, toast: (text, tone) => session.toast(text, tone) }));
	$effect(() => void editor.load());
	$effect(() =>
		hub.subscribe(`ws:${workspace.id}`, (event) => {
			if (event.name === "mods.changed" && (event.payload as { modId?: string }).modId === modId) void editor.load();
		}),
	);

	/** The mod's project: the newest one named "Mod: <id>". */
	const chatProject = $derived([...session.containers].reverse().find((c) => c.title === modChatTitle(modId)) ?? null);
	$effect(() => {
		const project = chatProject;
		untrack(() => session.setChatScope(project?.chatId ? { containerId: project.id, chatId: project.chatId, title: project.title } : null));
	});
	$effect(() => () => session.setChatScope(null));

	const title = $derived(editor.mod?.name ?? modId);
	const chips = $derived([{ id: "mod", label: `mods/${modId}/` }, ...(editor.open ? [{ id: "mod-file", label: editor.open }] : [])]);

	/** With no project yet, the first question makes it; the agent is told how to hand changes over. */
	const ask = (text: string) => session.askNewProject(changeModMessage(modId, text), { title: modChatTitle(modId), open: false });

	function askAbout(path: string) {
		const chat = session.chat;
		if (chat) chat.draft = `About ${path} in the mod ${modId}: `;
		else session.toast("Ask in the chat at the right.");
	}
</script>

<svelte:head><title>Edit {title} · Mods · {workspace.name} · Yard</title></svelte:head>

<PageWithChat {session} title="Make it with AI" mark={title} placeholder="Change the mod…" single={!!chatProject} {chips} {ask}>
	<ModEditor {editor} {base} canEdit={session.canEdit} onask={askAbout} />
</PageWithChat>
