<script lang="ts">
	/*
	 * An agent DM of Chat (plan W37): `/[org]/chat/agent/<chat>` one of my workspace chats with the agent (the old
	 * `/w/<ws>/chat?id=` page comes here), `/[org]/chat/agent/new` starts one in the first project.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import AgentDm from "#lib/chat-web/AgentDm.svelte";
	import { AgentDmSystem } from "#lib/chat-web/agent-dm.svelte.ts";
	import { getChat } from "#lib/chat-web/chat.svelte.ts";
	import { composerModel } from "#lib/composer/sources.svelte.ts";
	import { agentDmKey, headTitle } from "#lib/chat-web/chat-model.ts";
	import { pageChrome } from "#lib/shell/panel/slots.svelte.ts";
	import { uploadFile } from "#lib/uploads.ts";

	const chat = getChat();
	const org = $derived(page.params.org ?? "");
	const id = $derived(page.params.chat ?? "");

	const dm: AgentDmSystem = new AgentDmSystem({
		me: chat.deps.me,
		projects: chat.deps.projects,
		href: (chatId) => `/${org}/chat/agent/${chatId}`,
		home: () => `/${org}/chat`,
		goto: (href, options) => void goto(href, { replaceState: options?.replaceState }),
		notify: chat.deps.notify,
		changed: () => void chat.loadAgentDms(),
		upload: (file, onProgress): Promise<{ path: string; size: number }> => {
			const ws: string | null = dm.projectId;
			if (!ws) return Promise.reject(new Error("The chat is not open yet."));
			return uploadFile(ws, file, { purpose: "attachments", onProgress });
		},
		storage: chat.deps.storage,
		org: () => chat.deps.org()?.id ?? null,
		slug: () => org || null,
		choice: (agent) => composerModel().choiceFor(agent),
	});

	$effect(() => {
		const chatId = id;
		if (chatId === "new") return;
		untrack(() => {
			void chat.select(agentDmKey(chatId), null);
			void dm.open(chatId);
			void dm.loadHistory();
		});
	});

	// `new`: starts one once the projects are there (a DM runs in one), and opens it in place of this address.
	let starting = false;
	$effect(() => {
		if (id !== "new" || starting || !chat.deps.projects().length) return;
		starting = true;
		untrack(() => void dm.newChat(undefined, { replaceState: true }).finally(() => (starting = false)));
	});

	$effect(() => () => dm.dispose());
	// A phone's top bar names the chat.
	pageChrome("agent-chat", () => ({ title: chat.stream ? headTitle(chat.stream.conversation) : id === "new" ? "New chat" : null }));
</script>

<AgentDm {dm} onback={() => void goto(`/${org}/chat`)} />
