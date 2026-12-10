<script lang="ts">
	/*
	 * An action, with the workspace's chat at the right about it (its title and its folder `actions/<slug>/` as the
	 * chat's context). The tab is in the address (`?tab=versions`); `?ask=` puts words in the chat (a row's "Ask an agent
	 * to change it"). The address names the action by its slug, or by its id.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	/** The address this page is at, read by the page slot (`[id]` in its file name is `params.id`). */
	let { params }: { params: Record<string, string | undefined> } = $props();
	import { Banner, Spinner } from "@yard/shared/ui";
	import ActionPage from "@yard/web/lib/actions/ActionPage.svelte";
	import { ACTION_PAGE_TABS, ActionPageState, type ActionPageTab } from "@yard/web/lib/actions/action-page.svelte.ts";
	import { resolveActionId } from "@yard/web/lib/actions/resolve.ts";
	import { copyText } from "@yard/web/lib/format/nav.ts";
	import { useSession } from "@yard/web/lib/state/workspace.svelte.ts";
	import PageWithChat from "@yard/web/lib/workspace/PageWithChat.svelte";
	import { showActionChat } from "@yard/web/lib/actions/action-chat.ts";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	$effect(() => untrack(() => session.setView("actions")));

	let model = $state<ActionPageState | null>(null);
	let missing = $state(false);

	$effect(() => {
		const slug = params.action ?? "";
		const ws = workspace.id;
		let stop: (() => void) | undefined;
		let gone = false;
		untrack(() => {
			model = null;
			missing = false;
			void resolveActionId(ws, slug).then((id) => {
				if (gone) return;
				if (!id) return void (missing = true);
				const made = new ActionPageState({ actionId: id, workspaceId: ws, base: () => base, canEdit: () => session.canEdit, toast: (text, tone, action) => session.toast(text, tone, action), goto: (href) => goto(href), copy: copyText });
				model = made;
				stop = made.start();
			});
		});
		return () => {
			gone = true;
			stop?.();
		};
	});

	const action = $derived(model?.action ?? null);
	// The action's own chat is the one at the right, while this page is open.
	const chatOf = $derived(action ? { id: action.id, title: action.title } : null);
	$effect(() => {
		const of = chatOf;
		if (!of) return;
		return untrack(() => showActionChat(session, of));
	});
	// An address with the id (a chat's card) moves to the one with the slug.
	$effect(() => {
		if (action && params.action !== action.slug) untrack(() => void goto(`${base}/actions/${encodeURIComponent(action.slug)}${page.url.search}`, { replaceState: true }));
	});

	const tab = $derived.by<ActionPageTab>(() => {
		const asked = page.url.searchParams.get("tab");
		if (asked && (ACTION_PAGE_TABS as readonly string[]).includes(asked)) return asked as ActionPageTab;
		return action?.kind === "workflow" ? "steps" : "run";
	});
	function setTab(next: ActionPageTab) {
		const url = new URL(page.url.href);
		url.searchParams.set("tab", next);
		void goto(`${url.pathname}${url.search}`, { replaceState: true });
	}

	/** Words for the chat: in its composer for the person to finish and send. */
	function ask(text: string) {
		const chat = session.chat;
		if (chat) {
			chat.draft = text;
			requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>("[data-chat-composer-area] textarea")?.focus());
		} else session.toast("Open the chat at the right to ask the agent.");
	}
	// `?ask=`: once the chat is there, its words go in, and the parameter goes.
	$effect(() => {
		const words = page.url.searchParams.get("ask");
		if (!words || !session.chat) return;
		untrack(() => {
			ask(words);
			const url = new URL(page.url.href);
			url.searchParams.delete("ask");
			void goto(`${url.pathname}${url.search}`, { replaceState: true });
		});
	});

	const chips = $derived(action ? [{ id: "action", label: action.title }, { id: "action-folder", label: `actions/${action.slug}/` }] : []);
	const projects = $derived(session.containers.map((c) => ({ id: c.id, title: c.title ?? c.slug })));
</script>

<svelte:head><title>{action?.title ?? "Action"} · {workspace.name} · Yard</title></svelte:head>

<PageWithChat {session} title="Chat" mark={action?.title} placeholder="Ask the agent to change this action…" {chips}>
	{#if missing}
		<div class="p-6"><Banner tone="red">This workspace has no action “{params.action}”.</Banner></div>
	{:else if model?.missing}
		<div class="p-6"><Banner tone="red">This action was deleted, or you cannot see it.</Banner></div>
	{:else if !model || !model.action}
		<div class="flex flex-1 items-center justify-center p-10">{#if model?.error}<Banner tone="red">{model.error}</Banner>{:else}<Spinner size={16} />{/if}</div>
	{:else}
		<ActionPage page={model} {tab} {base} {projects} canEdit={session.canEdit} ontab={setTab} onask={ask} />
	{/if}
</PageWithChat>
