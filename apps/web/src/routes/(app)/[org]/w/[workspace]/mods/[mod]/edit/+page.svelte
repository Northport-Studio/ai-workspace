<script lang="ts">
	/*
	 * Make or change a mod with AI (prototype "mod-editor"): the chat with the agent at the left, the mod's files with
	 * its newest draft in the middle, the drafts to review, live preview, bus and keys at the right. The chat is the
	 * mod's project, "Mod: <id>" (made by Make a mod, or by the first question asked here); the agent sends each change
	 * with `yard mod draft`, and it shows here. This page draws the chat itself (`PageWithChat` with `inline`), so it
	 * sits at the left. `?from=<place>` says where the mod was suggested.
	 */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { goto } from "$app/navigation";
	import { VIEW_SLOTS, type ViewDef } from "@yard/shared/view";
	import ChatPanel from "#lib/chat/ChatPanel.svelte";
	import { renderMarkdown } from "#lib/chat/markdown.ts";
	import { hub } from "#lib/realtime/hub.ts";
	import ModEditor from "#lib/mods/ModEditor.svelte";
	import { ModWorkbenchState } from "#lib/mods/editor/mod-workbench.svelte.ts";
	import { changeModMessage, modChatTitle } from "#lib/mods/make-mod.ts";
	import { ModEditorState } from "#lib/mods/mod-editor.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { viewRegistry } from "#lib/views/registry.svelte.ts";
	import PageWithChat from "#lib/workspace/PageWithChat.svelte";

	const session = useSession();
	const org = getOrgState();
	const workspace = $derived(session.workspace!);
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const modId = $derived(page.params.mod ?? "");
	const origin = $derived(page.url.searchParams.get("from"));
	const orgAdmin = $derived(org.isAdmin);
	$effect(() => untrack(() => session.setView("mods")));

	/** The mod's views as approved and on here, from the app's view registry. */
	function approvedViews(): ViewDef[] {
		const seen = new Map<string, ViewDef>();
		for (const slot of VIEW_SLOTS) for (const entry of viewRegistry.forSlot(slot)) if (entry.mod === modId) seen.set(entry.key, entry.view);
		return [...seen.values()];
	}

	const editor = $derived(new ModEditorState({ workspaceId: workspace.id, modId, toast: (text, tone) => session.toast(text, tone) }));
	const workbench = $derived(
		new ModWorkbenchState({
			workspaceId: workspace.id,
			modId,
			editor,
			orgAdmin: untrack(() => orgAdmin),
			toast: (text, tone) => session.toast(text, tone),
			approvedViews,
			host: { markdown: (text) => renderMarkdown(text), component: (name) => viewRegistry.component(name, modId) },
		}),
	);
	$effect(() => void editor.load());
	$effect(() => void workbench.load());
	$effect(() =>
		hub.subscribe(`ws:${workspace.id}`, (event) => {
			workbench.record(event);
			if (event.name === "mods.changed" && (event.payload as { modId?: string }).modId === modId) void Promise.all([editor.load(), workbench.load()]);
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

	/** `?ask=<text>` ("Change it with AI" on the Mods page): asked once, in the mod's chat, or in a new one. */
	let asked = false; // ui-state: the `?ask=` question was sent
	$effect(() => {
		const text = page.url.searchParams.get("ask")?.trim();
		if (!text || asked || editor.loading) return;
		asked = true;
		untrack(() => {
			const chat = chatProject ? session.chat : null;
			void (chat ? chat.send(changeModMessage(modId, text)) : ask(text));
			const url = new URL(page.url.href);
			url.searchParams.delete("ask");
			void goto(`${url.pathname}${url.search}`, { replaceState: true });
		});
	});

	function askAbout(path: string) {
		const chat = session.chat;
		if (chat) chat.draft = `About ${path} in the mod ${modId}: `;
		else session.toast("Ask in the chat at the left.");
	}

	/** Test in a chat: the mod's chat is asked to run it against a test message (made with that question when there is none). */
	function test() {
		const chat = chatProject ? session.chat : null;
		if (chat) void chat.send(workbench.testMessage);
		else void ask(workbench.testMessage);
	}
</script>

<svelte:head><title>Edit {title} · Mods · {workspace.name} · Yard</title></svelte:head>

{#snippet chat()}
	<ChatPanel {session} pin={session.chatPin} fixed onminimise={() => {}} />
{/snippet}

<PageWithChat {session} project inline title="Make it with AI" mark={title} placeholder="Change the mod…" single={!!chatProject} {chips} {ask}>
	<ModEditor {editor} {workbench} modsHref={`${base}/mods`} pageHref={`${base}/mods/${modId}`} {origin} canEdit={session.canEdit} placeName={orgAdmin ? (org.org?.name ?? "The org") : workspace.name} {chat} onask={askAbout} ontest={test} />
</PageWithChat>
