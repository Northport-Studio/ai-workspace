<script lang="ts">
	/*
	 * Inbox: what is for me (messages, mentions, comments), and my conversations with people (direct messages and
	 * channels), apart from agent chats. `?c=<id>` opens a conversation; a pasted or dropped file goes to
	 * `uploads/messages/<id>/` and is shown inline when it is a picture. Only the author edits or deletes a message.
	 */
	import { tick, untrack } from "svelte";
	import { copyText } from "#lib/format/nav.ts";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import type { ConversationMessageDto, InboxItem } from "@yard/shared/contract";
	import { AGENT_HANDLES, agentSignature, proposalAs, readLine } from "@yard/shared";
	import { AttachPicker, Avatar, Button, carriesItems, copyItems, FileCard, Icon, IconButton, ImageGallery, MentionChip, MentionPeek, MessageEmbed, ProposalCard, QuotedMessage, StagedFileCard, dragCarries, itemOfWorkRef, readDrop, setItemDrag, MessageActions, MessageReactions, PageHeader, ReferenceCard, TextArea, TextField, UseInMenu, cx, type ComposerAttachSource, type LinkedRow } from "@yard/shared/ui";
	import { NavItemActions, projectRow } from "#lib/workspace/nav-items.svelte.ts";
	import type { Reference } from "@yard/shared/doc";
	import { entityHref, type EntityRef } from "@yard/shared/entity";
	import { api, unwrap } from "#lib/api.ts";
	import AgentReply from "#lib/chat/AgentReply.svelte";
	import { MentionPeeks, mentionHost } from "#lib/chat/mention-peek.svelte.ts";
	import { referenceChipOf } from "#lib/chat/message-mentions.ts";
	import { githubLinksOf } from "#lib/github/links.svelte.ts";
	import { MessageCards, messageRefOnly, quoteLabelOf, quoteOf } from "#lib/messages/message-cards.svelte.ts";
	import ComposerAttachMenu from "@yard/shared/ui/app/composer/ComposerAttachMenu.svelte";
	import { MessageAttachSources } from "#lib/messages/attach-sources.svelte.ts";
	import { fileBadge, stagedNote } from "#lib/messages/file-facts.ts";
	import { MessageFileFacts } from "#lib/messages/file-facts.svelte.ts";
	import { referencesOfMarkdown } from "@yard/shared/entity";
	import { MessageMentions } from "#lib/messages/message-mentions.svelte.ts";
	import MessageComposer from "#lib/messages/MessageComposer.svelte";
	import { conversationDock } from "#lib/messages/dock.svelte.ts";
	import { isEmptyDrop, messageOfDrop } from "#lib/messages/message-drop.ts";
	import { rawFileUrl, type CodeRoot } from "#lib/code/roots.ts";
	import EntityLinkedPanel from "#lib/links/EntityLinkedPanel.svelte";
	import { EntityLinked } from "#lib/links/entity-linked.svelte.ts";
	import { CONVERSATION_FILE_FILTERS, CONVERSATION_TABS, asConversationTab, conversationFiles, filterCounts, filterFiles, sendFilesBody, type ConversationFile, type ConversationFileFilter } from "#lib/messages/conversation-files.ts";
	import { ConversationView, INBOX_FILTERS, InboxList, MessageFileUse, conversationLabel, messageLinkItem, messageUrl, messagesFor, plainMessage, taskFromMessage, useInProjects, type InboxFilter } from "#lib/messages/messages.svelte.ts";
	import { SvelteMap } from "svelte/reactivity";

	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";

	const session = useSession();
	$effect(() => untrack(() => session.setView("inbox")));
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	/** A proposal card's Open beside: the project's chat beside what is on screen, as a sidebar row's does. */
	const navItems = $derived(new NavItemActions(session, base, (href) => goto(href)));
	function openBeside(projectId: string, href: string): void {
		const container = session.containers.find((c) => c.id === projectId);
		const open = container ? navItems.menu(projectRow(session, container, false)).onopenbeside : undefined;
		if (open) open();
		else void goto(href);
	}
	/** "Read more" under an agent's answer: asks the same agent for the 50 messages before the window it read. */
	function readMore(on: ConversationView, message: ConversationMessageDto): void {
		const handle = AGENT_HANDLES.find((a) => a.provider === message.agent?.provider)?.handle;
		if (!handle) return;
		void on.post(`@${handle} Read more: the 50 messages before #${message.seq}`, []);
	}
	const workspaceId = $derived(session.workspace?.id ?? "");
	const me = $derived(session.user.id);
	const messages = $derived(workspaceId ? messagesFor(workspaceId, me) : null);
	$effect(() => messages?.start());

	const openId = $derived(page.url.searchParams.get("c"));
	const open = $derived(openId && messages ? messages.byId(openId) : undefined);
	const view = $derived(openId && messages ? new ConversationView(messages, openId) : null);
	$effect(() => view?.start());

	let filter = $state<InboxFilter>((page.url.searchParams.get("filter") as InboxFilter) ?? "all");
	const inbox = $derived(workspaceId ? new InboxList(workspaceId) : null);
	$effect(() => {
		const f = filter;
		const list = inbox;
		if (!openId) untrack(() => void list?.load(f));
	});

	const go = (id: string | null) => goto(id ? `${base}/inbox?c=${id}` : `${base}/inbox`);

	// ── The side panel: one thing at a time, a thread (`t`), one message's links and comments (`m`), or one of the
	// header's sub-tabs (`p`: the conversation's Files, Linked or Pinned). It has a title and Close, never tabs of its own.
	const threadId = $derived(openId ? page.url.searchParams.get("t") : null);
	const aboutId = $derived(openId && !threadId ? page.url.searchParams.get("m") : null);
	const tab = $derived(openId && !threadId && !aboutId ? asConversationTab(page.url.searchParams.get("p")) : null);
	const thread = $derived(threadId && openId && messages ? new ConversationView(messages, openId, threadId) : null);
	$effect(() => thread?.start());
	const side = (param: "t" | "m" | "p", id: string | null) => {
		const url = new URL(page.url.href);
		url.searchParams.delete("t");
		url.searchParams.delete("m");
		url.searchParams.delete("p");
		if (id) url.searchParams.set(param, id);
		return goto(`${url.pathname}${url.search}`, { replaceState: true });
	};
	const where = $derived(open ? conversationLabel(open) : "a conversation");
	// A message's link (`?c=…&m=…`, or `&t=…` for a thread) opens with that message in view, once it has loaded.
	let scrolledTo: string | null = null; // ui-state: the message last brought into view
	$effect(() => {
		const target = aboutId ?? threadId;
		void view?.messages.length;
		if (!target || target === scrolledTo) return;
		void tick().then(() => {
			const node = document.querySelector<HTMLElement>(`[data-message="${CSS.escape(target)}"]`);
			if (!node || scrolledTo === target) return;
			scrolledTo = target;
			node.scrollIntoView({ block: "center" });
		});
	});
	const aboutMessage = $derived(aboutId ? (view?.messages.find((m) => m.id === aboutId) ?? thread?.messages.find((m) => m.id === aboutId)) : undefined);
	let about = $state<EntityLinked | null>(null);
	$effect(() => {
		const id = aboutId;
		if (!id || !workspaceId) return;
		const made = new EntityLinked(workspaceId, `conversation-message:${id}`, { label: () => (aboutMessage ? `${aboutMessage.author.name} in ${where}` : "Message"), titles: (key) => madeTasks.get(key), toast: (text) => session.toast(text, "error") });
		about = made;
		const stop = untrack(() => made.start());
		return () => {
			stop();
			if (about === made) about = null;
		};
	});
	// What links to the conversation itself (its Linked sub-tab).
	let linked = $state<EntityLinked | null>(null);
	$effect(() => {
		const id = openId;
		if (!id || !workspaceId) return;
		const made = new EntityLinked(workspaceId, `conversation:${id}`, { label: () => where, titles: (key) => madeTasks.get(key), toast: (text) => session.toast(text, "error") });
		linked = made;
		const stop = untrack(() => made.start());
		return () => {
			stop();
			if (linked === made) linked = null;
		};
	});
	const pinned = $derived(view ? view.messages.filter((m) => m.pinnedAt && !m.deletedAt) : []);
	const linkedCount = $derived.by(() => {
		const links = linked?.linked.links;
		return links ? links.incoming.length + links.outgoing.length + links.attached.length : 0;
	});

	// ── Files sub-tab: kind filters, grid or list, bulk Use in / Attach / Send, and where a file is used ──
	const files = $derived(view ? conversationFiles(view.messages) : []);
	const fileCounts = $derived(filterCounts(files, me));
	let fileFilter = $state<ConversationFileFilter>("all");
	let fileLayout = $state<"grid" | "list">("grid");
	let picked_files = $state.raw<string[]>([]);
	let previewPath = $state<string | null>(null);
	const shownFiles = $derived(filterFiles(files, fileFilter, me));
	const pickedFiles = $derived(files.filter((f) => picked_files.includes(f.path)));
	const preview = $derived(previewPath ? files.find((f) => f.path === previewPath) : undefined);
	const togglePick = (path: string) => (picked_files = picked_files.includes(path) ? picked_files.filter((p) => p !== path) : [...picked_files, path]);
	$effect(() => {
		void openId;
		picked_files = [];
		previewPath = null;
	});
	let previewLinks = $state<EntityLinked | null>(null);
	$effect(() => {
		const file = preview;
		if (!file || file.kind === "link" || !workspaceId) return;
		const made = new EntityLinked(workspaceId, `file:${file.path}`, { label: () => file.name, titles: (key) => madeTasks.get(key), toast: (text) => session.toast(text, "error") });
		previewLinks = made;
		const stop = untrack(() => made.start());
		return () => {
			stop();
			if (previewLinks === made) previewLinks = null;
		};
	});
	const sendTargets = $derived((messages?.conversations ?? []).filter((c) => c.id !== openId));
	const useInPicked = (projectId: string) => {
		for (const file of pickedFiles) if (file.kind !== "link") useIn(file.path, projectId);
	};
	const attachPicked = () => {
		if (!view) return;
		const add = pickedFiles.filter((f) => f.kind !== "link" && !view.attachments.includes(f.path));
		view.files.addPaths(add.map((f) => ({ name: f.name, path: f.path })));
		session.toast(`${add.length} ${add.length === 1 ? "file" : "files"} added to your message`);
	};
	async function sendPicked(conversationId: string) {
		const to = messages?.byId(conversationId);
		if (!to || !pickedFiles.length) return;
		const res = await api.POST("/v1/conversations/{id}/messages", { params: { path: { id: to.id } }, body: { body: sendFilesBody(pickedFiles), attachments: [], alsoInChannel: false } });
		session.toast(res.data ? `Sent ${pickedFiles.length} to ${conversationLabel(to)}` : `Could not send to ${conversationLabel(to)}`, res.data ? "default" : "error");
	}
	const filesFolder = $derived(openId ? `uploads/messages/${openId}` : "uploads/messages");
	const sidePanelLabel = $derived(tab ? (CONVERSATION_TABS.find((t) => t.id === tab)?.label ?? "") : "");
	const projectSlug = (id: string) => session.containers.find((container) => container.id === id)?.slug;
	const openLinked = (row: LinkedRow) => goto(entityHref(row.key, base, { projectSlug }));
	const openItem = (item: InboxItem) => {
		if (item.place.key.startsWith("conversation:")) return go(item.place.key.slice("conversation:".length));
		// A mention or comment elsewhere opens the thing it was written in (a doc, a task, a calendar entry, …).
		return goto(entityHref(item.place.key, base, { projectSlug }));
	};

	// ── New message ─────────────────────────────────────────────────────
	let composing = $state<"dm" | "channel" | null>(null);
	let picked = $state.raw<string[]>([]);
	let channelName = $state("");
	let people = $state.raw<{ userId: string; name: string }[]>([]);
	async function startComposing(kind: "dm" | "channel") {
		composing = kind;
		picked = [];
		channelName = "";
		peopleQuery = "";
		await loadPeople();
	}
	// The sidebar's Messages "+" (and its ⋯) open this composer with `?new=dm` or `?new=channel`; the link is used once.
	$effect(() => {
		const kind = page.url.searchParams.get("new");
		if (kind !== "dm" && kind !== "channel") return;
		untrack(() => {
			void startComposing(kind);
			const url = new URL(page.url.href);
			url.searchParams.delete("new");
			void goto(`${url.pathname}${url.search}`, { replaceState: true });
		});
	});
	// Find a person by name, as Slack's "To:" and Discord's friend picker do; the people already picked stay listed.
	let peopleQuery = $state("");
	const shownPeople = $derived.by(() => {
		const q = peopleQuery.trim().toLowerCase();
		return q ? people.filter((person) => picked.includes(person.userId) || person.name.toLowerCase().includes(q)) : people;
	});
	async function loadPeople() {
		const org = session.workspace?.orgId;
		if (org && !people.length) people = (await unwrap(api.GET("/v1/orgs/{org}/members", { params: { path: { org } } }))).members.filter((person) => person.userId !== me);
	}
	async function create() {
		if (!messages || !composing) return;
		const made = await messages.create(composing, picked, composing === "channel" ? channelName.trim().replace(/^#/, "") : undefined);
		composing = null;
		void go(made.id);
	}

	// ── The open conversation ───────────────────────────────────────────
	let editing = $state<{ id: string; body: string } | null>(null);
	const isPicture = (path: string) => /\.(png|jpe?g|gif|webp|avif|svg)$/i.test(path);
	const fileName = (path: string) => path.split("/").pop()?.replace(/^[a-z0-9]{8}-/, "") ?? path;
	const fileUrl = (path: string) => rawFileUrl(workspaceId, { scope: "workspace" }, path);
	/** A message's pictures: two or more show as a gallery. */
	const picturesOf = (message: ConversationMessageDto) => message.attachments.filter(isPicture);
	// "Use in…": a message's file goes to one of my open projects, into its `.yard/attachments/`.
	const projects = $derived(useInProjects(session.containers, me));
	const fileUse = new MessageFileUse(
		(text, tone) => session.toast(text, tone),
		(id) => void session.containerState?.refresh(id),
	);
	const useIn = (path: string, id: string) => {
		const project = projects.find((p) => p.id === id);
		if (project) void fileUse.use(path, project);
	};
	const plain = plainMessage;

	// ── What a message references: chips with a hover card in its text, live cards under it ──
	const github = $derived(githubLinksOf(workspaceId));
	$effect(() => (workspaceId ? github.use() : undefined));
	const githubPlace = $derived({ base, container: null, worktrees: [] as string[] });
	const githubPill = $derived((url: string, text: string | null) => github.pill(url, text, githubPlace));
	const referencePill = $derived((source: string) => github.referencePill(source, githubPlace));
	const mentions = $derived(new MentionPeeks(mentionHost({ session, workspaceId, base, project: () => null })));
	const refHref = (key: string) => entityHref(key, base, { projectSlug });
	/** People, tasks, projects, dates and messages are chips here too (an agent's reply draws only what it can open). */
	const OWN_CHIPS = new Set(["task", "project", "person", "date", "cycle", "calendar-entry", "conversation", "conversation-message"]);
	const referenceChip = $derived((ref: Reference) => {
		const drawn = referenceChipOf(ref, { chip: (r, extra) => mentions.chip(r, extra), missing: (r) => mentions.missing(r) });
		if (drawn || !OWN_CHIPS.has(ref.kind)) return drawn;
		return mentions.chip({ kind: ref.kind, id: ref.target, label: ref.title || ref.target } as EntityRef, { href: refHref(`${ref.kind}:${ref.target}`) });
	});
	const cards = $derived(
		new MessageCards({
			workspaceId,
			base,
			github,
			docs: () => session.sheets?.library.docs ?? [],
			taskHref: (id) => refHref(`task:${id}`),
			docHref: (id) => refHref(`doc:${id}`),
			conversation: (id) => {
				const conversation = messages?.byId(id);
				return conversation ? conversationLabel(conversation) : null;
			},
			messageHref: (message) => messageUrl(message, "", base),
		}),
	);
	/** A sent file's size, pages or rows, read once: the file card's line. */
	const fileFacts = $derived(new MessageFileFacts((path) => fileUrl(path)));
	const chipOf = (event: Event) => (event.target instanceof Element ? event.target.closest<HTMLElement>("[data-mention]:not([data-file-link])") : null);
	function chipOver(event: PointerEvent) {
		if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
		const chip = chipOf(event);
		if (chip) mentions.hover(chip);
	}
	function chipOut(event: PointerEvent) {
		const chip = chipOf(event);
		if (chip && !chip.contains(event.relatedTarget as Node | null)) mentions.leave();
	}
	function chipFocus(event: FocusEvent) {
		const chip = chipOf(event);
		if (chip?.matches(":focus-visible")) mentions.focus(chip);
	}
	async function copy(text: string, said: string) {
		if (await copyText(text)) session.toast(said);
		else session.toast("Could not copy", "error");
	}
	/** Tasks made here, so "Links here" names them rather than showing their ids. */
	const madeTasks = new SvelteMap<string, string>();
	async function makeTask(on: ConversationView, message: ConversationMessageDto) {
		const made = await on.makeTask(message, where);
		if (made) madeTasks.set(`task:${made.id}`, `T-${made.number} ${taskFromMessage(message, where).title}`);
		if (made) session.toast(`Made T-${made.number} from the message`);
		else if (on.error) session.toast(on.error, "error");
	}
	/** "Use in…" from the hover bar: every file of the message goes to the project. */
	const useAll = (message: ConversationMessageDto, id: string) => {
		for (const path of message.attachments) useIn(path, id);
	};

	function onpaste(event: ClipboardEvent) {
		// A thing copied in the app joins the draft as dropping it on the composer does.
		if (view && carriesItems(event.clipboardData)) {
			const dropped = messageOfDrop(readDrop(event.clipboardData));
			if (!isEmptyDrop(dropped)) {
				event.preventDefault();
				intoDraft(view, dropped);
				return;
			}
		}
		const files = [...(event.clipboardData?.files ?? [])];
		if (!files.length || !view) return;
		event.preventDefault();
		view.attach(files, { pasted: true });
	}
	/** A message's file dragged out: a workspace file, which a project's row or tab takes (it says so before the drop). */
	function dragFile(event: DragEvent, path: string) {
		setItemDrag(event.dataTransfer, itemOfWorkRef({ kind: "file", id: path, label: fileName(path), path }));
		if (event.dataTransfer) event.dataTransfer.effectAllowed = "copy";
	}
	// ── Drops: on the conversation the dropped things are sent at once, on the composer they join the draft ──
	/** Where a drag in flight would land, so the target says what the drop does before it happens. */
	let dropOver = $state<"pane" | "composer" | null>(null);
	const dragover = (where: "pane" | "composer") => (event: DragEvent) => {
		if (!view || !dragCarries(event.dataTransfer?.types)) return;
		event.preventDefault();
		event.stopPropagation();
		if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
		dropOver = where;
	};
	const dragleave = (event: DragEvent) => {
		if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) dropOver = null;
	};
	const drop = (where: "pane" | "composer") => async (event: DragEvent) => {
		dropOver = null;
		const on = view;
		const dropped = messageOfDrop(readDrop(event.dataTransfer));
		if (!on || isEmptyDrop(dropped)) return;
		event.preventDefault();
		event.stopPropagation();
		if (where === "composer") return intoDraft(on, dropped);
		const copies = (await Promise.all(dropped.paths.map((one) => fileAt(one.path, one.name)))).filter((file): file is File => !!file);
		await on.post(dropped.text, [...dropped.files, ...copies]);
	};
	/** What a drop on the composer (or a paste of a copied thing) adds to the draft. */
	function intoDraft(on: ConversationView, dropped: ReturnType<typeof messageOfDrop>) {
		// A copied message link, alone: the reply quotes it.
		const quoted = !dropped.files.length && !dropped.paths.length ? messageRefOnly(dropped.text) : null;
		if (quoted) on.quoting = quoted;
		else if (dropped.text) on.draft = on.draft.trim() ? `${on.draft.replace(/\s+$/, "")}\n${dropped.text}` : dropped.text;
		if (dropped.files.length) void on.attach(dropped.files);
		for (const one of dropped.paths) void attachFile(on, one.path, one.name);
	}
	const sendOnEnter = (on: ConversationView | null) => (event: KeyboardEvent) => {
		if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			void on?.send();
		}
	};
	// ── `@` in the composer: people, docs and sections, tasks, projects, pull requests, files, dates ──
	const atList = $derived(
		workspaceId
			? new MessageMentions({
					workspaceId,
					people: () => people,
					docs: () => (session.sheets?.library.docs ?? []).filter((doc) => !doc.archived),
					projects: () => session.containers.filter((container) => !container.closedAt).map((container) => ({ id: container.id, name: container.title || container.slug })),
					repos: () => github.repos,
					prepare: () => void loadPeople().catch(() => {}),
					where: () => where,
				})
			: null,
	);
	/** Shift Enter on a file or a doc in the `@` list: a copy of it goes with the message, as a pasted file does. */
	async function attachFile(on: ConversationView, path: string, name: string, root: CodeRoot = { scope: "workspace" }): Promise<boolean> {
		const file = await fileAt(path, name, root);
		if (file) on.attach([file]);
		return !!file;
	}
	/** A copy of a workspace (or a project's) file, to upload with a message (a message's files live in its conversation's folder). */
	async function fileAt(path: string, name: string, root: CodeRoot = { scope: "workspace" }): Promise<File | null> {
		try {
			const res = await fetch(rawFileUrl(workspaceId, root, path), { credentials: "include" });
			if (!res.ok) throw new Error(String(res.status));
			return new File([await res.blob()], name, { type: res.headers.get("content-type") ?? "" });
		} catch {
			session.toast(`Could not attach ${name}`, "error");
			return null;
		}
	}
	// ── The composer's +: this computer, a workspace file, a project's file, a canvas block, an app's page ──
	let attachAnchor = $state<HTMLElement | null>(null); // ui-state: the + button, while its menu is open
	let uploadInput = $state<HTMLInputElement | null>(null); // ui-state: the hidden file input of "Upload from computer"
	const attachSources = $derived.by(() => {
		const on = view;
		if (!on || !workspaceId) return null;
		return new MessageAttachSources({
			workspaceId,
			projects: () => session.containers.filter((container) => !container.closedAt).map((container) => ({ id: container.id, slug: container.slug, title: container.title || container.slug })),
			attach: (root, path, name) => attachFile(on, path, name, root),
			insert: (text) => (on.draft = on.draft.trim() ? `${on.draft.replace(/\s+$/, "")}\n${text}\n` : `${text}\n`),
		});
	});
	const attachFrom = $derived<ComposerAttachSource[]>(
		attachSources
			? [
					{ id: "computer", label: "Upload from computer", icon: "upload", hint: "⌘U", run: () => uploadInput?.click() },
					{ id: "workspace", label: "From workspace files", icon: "folder", detail: "uploads/, canvas notes, docs", run: () => attachSources.open("workspace") },
					{ id: "project", label: "From a project", icon: "book-marked", detail: "A file in a project's checkout", run: () => attachSources.open("project") },
					{ id: "block", label: "A canvas block", icon: "layers", detail: "Sends the block as a card", run: () => attachSources.open("block") },
					{ id: "app", label: "Screenshot of an app", icon: "monitor", detail: "Captures a running app's page", run: () => attachSources.open("app") },
				]
			: [],
	);
	/** The pictures shared here lately, newest first: one click puts one in the message again. */
	const recentPictures = $derived(files.filter((file) => file.kind === "image").slice(-6).reverse());
	function uploadPicked(event: Event & { currentTarget: HTMLInputElement }) {
		const picked = [...(event.currentTarget.files ?? [])];
		event.currentTarget.value = "";
		if (picked.length) view?.attach(picked);
	}
	/** ⌘U: upload from this computer, while a conversation is open. */
	function shortcut(event: KeyboardEvent) {
		if (!view || composing || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "u") return;
		event.preventDefault();
		uploadInput?.click();
	}
	/** What the draft references, as the chips over it ("Referencing"). */
	const draftRefs = $derived(view ? referencesOfMarkdown(view.draft) : []);
	async function saveEdit(on: ConversationView, message: ConversationMessageDto) {
		if (!editing) return;
		const body = editing.body.trim();
		editing = null;
		if (body && body !== message.body) await on.edit(message.id, body);
	}
</script>

<svelte:window onkeydown={shortcut} />

{#snippet messageRow(on: ConversationView, message: ConversationMessageDto, inThread: boolean)}
	<article class={cx("group relative flex gap-3 py-2", (message.id === aboutId || message.id === threadId) && !inThread && "rounded bg-(--press)/60")} data-message={message.id}>
		<Avatar name={message.author.name} seed={message.author.id} size={28} src={message.author.image ?? undefined} />
		<div class="min-w-0 flex-1">
			<div class="flex items-baseline gap-2 text-(length:--text-md)/(--lh)">
				<span class="font-medium" data-message-author={message.agent ? "agent" : "person"}>{message.agent ? agentSignature(message.agent.provider, message.author.name) : message.author.name}</span>
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{relativeTime(message.createdAt)}{message.editedAt ? " · edited" : ""}</span>
				{#if message.pinnedAt}<span class="flex items-center gap-0.5 text-(length:--text-sm)/(--lh) text-(--text-2)" data-pinned><Icon name="pin" size={11} />Pinned</span>{/if}
				{#if message.alsoInChannel && !inThread}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">replied in a thread</span>{/if}
			</div>
			{#if message.deletedAt}
				<p class="text-(length:--text-md)/(--lh) italic text-(--text-2)">Message deleted</p>
			{:else if editing?.id === message.id}
				<TextArea value={editing.body} rows={2} autosize ariaLabel="Edit message" oninput={(value) => editing && (editing.body = value)} onkeydown={(event) => (event.key === "Enter" && !event.shiftKey ? (event.preventDefault(), void saveEdit(on, message)) : event.key === "Escape" && (editing = null))} />
			{:else}
				{@const quoted = quoteOf(message.body)}
				{#if quoted}
					{@const read = cards.message(quoted.id, quoted.label)}
					<div class="mt-1 max-w-xl" data-message-quote={quoted.id}>
						<QuotedMessage author={read.author.name} where={read.where} when={read.when} excerpt={read.text} href={read.href || null} loading={read.loading} missing={read.missing} />
					</div>
				{/if}
				<div class="break-words text-(length:--text-md)/(--lh)" data-message-body>
					<AgentReply text={quoted ? quoted.rest : message.body} {githubPill} {referencePill} {referenceChip} />
				</div>
				{#if message.agent?.read.length}
					<p class="mt-1 flex flex-wrap items-center gap-x-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-agent-read>
						<span>{readLine(message.agent.read)}</span>
						<button type="button" class="font-medium text-accent-text hover:underline" onclick={() => readMore(on, message)}>Read more</button>
					</p>
				{/if}
				{#if message.proposal}
					{@const card = message.proposal}
					<div class="mt-1.5 max-w-xl" data-message-proposal={card.id}>
						<ProposalCard
							proposal={proposalAs(card, me)}
							busy={on.proposalBusy === card.id}
							error={on.proposalErrors[card.id] || undefined}
							onconfirm={() => void on.proposal(message, { kind: "confirm" })}
							onsave={(payload) => void on.proposal(message, { kind: "edit", payload })}
							oncancel={() => void on.proposal(message, { kind: "cancel" })}
							ondecide={(decision, choice) => void on.proposal(message, { kind: "decide", decision, choice })}
							onundo={() => void on.proposal(message, { kind: "undo" })}
							onopen={(href) => void goto(href)}
							onopenbeside={() => card.project && openBeside(card.project.id, card.project.href)}
						/>
					</div>
				{/if}
				{@const shown = cards.cards(message.body)}
				{#if shown.length}
					<div class="mt-1.5 flex flex-col gap-1.5" data-message-cards>
						{#each shown as card (card.key)}
							{#if card.type === "message"}
								{@const { key: _key, type: _type, ...embed } = card}
								<MessageEmbed {...embed} />
							{:else}
								{@const { key: _key, type: _type, ...reference } = card}
								<ReferenceCard {...reference} />
							{/if}
						{/each}
					</div>
				{/if}
			{/if}
			{#if picturesOf(message).length > 1}
				{@const pictures = picturesOf(message)}
				<ImageGallery images={pictures.map((path) => ({ path, src: fileUrl(path), name: fileName(path), href: `${base}/everything?path=${encodeURIComponent(path)}` }))} ondragstart={(event, image) => dragFile(event, image.path)}>
					{#snippet use()}<UseInMenu {projects} name={`${pictures.length} images`} busy={!!fileUse.busy} onpick={(id) => pictures.forEach((path) => useIn(path, id))} />{/snippet}
				</ImageGallery>
			{/if}
			{#each message.attachments as path (path)}
				{#if isPicture(path) && picturesOf(message).length > 1}
					<!-- In the gallery above. -->
				{:else if isPicture(path)}
					<div class="group/file relative mt-2 w-fit max-w-full" data-message-file={path} draggable="true" ondragstart={(event) => dragFile(event, path)} role="group" aria-label={fileName(path)}>
						<img class="max-h-72 max-w-full rounded border border-line" src={fileUrl(path)} alt={fileName(path)} />
						<span class="absolute right-1.5 top-1.5 rounded-(--r-2) bg-(--panel) opacity-0 shadow-overlay transition-opacity group-focus-within/file:opacity-100 group-hover/file:opacity-100 max-sm:opacity-100">
							<UseInMenu compact {projects} name={fileName(path)} busy={fileUse.busy === path} onpick={(id) => useIn(path, id)} />
						</span>
					</div>
				{:else}
					<div class="mt-2" data-message-file={path} draggable="true" ondragstart={(event) => dragFile(event, path)} role="group" aria-label={fileName(path)}>
						<FileCard name={fileName(path)} note={fileFacts.note(path, fileName(path))} badge={fileBadge(path)} href={`${base}/everything?path=${encodeURIComponent(path)}`} download={fileUrl(path)}>
							{#snippet use()}<UseInMenu {projects} name={fileName(path)} busy={fileUse.busy === path} onpick={(id) => useIn(path, id)} />{/snippet}
						</FileCard>
					</div>
				{/if}
			{/each}
			<MessageReactions reactions={message.reactions} ontoggle={(emoji) => void on.react(message.id, emoji)} />
			{#if !inThread && message.replies > 0}
				<button type="button" class="mt-1 text-(length:--text-sm)/(--lh) font-medium text-accent-text hover:underline" onclick={() => side("t", message.id)} data-open-thread={message.id}>{message.replies} {message.replies === 1 ? "reply" : "replies"}</button>
			{/if}
		</div>
		{#if !message.deletedAt}
			<span class="absolute right-0 top-0 -translate-y-1/3">
				<MessageActions
					pinned={!!message.pinnedAt}
					onreact={(emoji) => void on.react(message.id, emoji)}
					onreply={inThread ? undefined : () => side("t", message.id)}
					projects={message.attachments.length ? projects : undefined}
					onuse={message.attachments.length ? (id) => useAll(message, id) : undefined}
					busy={!!fileUse.busy}
					onmaketask={() => void makeTask(on, message)}
					onlink={() => void copyItems([messageLinkItem(message, where, window.location.origin, base)]).then((ok) => session.toast(ok ? "Link copied" : "Could not copy the link", ok ? "default" : "error"))}
					oncomment={() => side("m", message.id)}
					onpin={() => void on.pin(message.id, !message.pinnedAt)}
					oncopy={() => void copy(plain(message.body), "Text copied")}
					onedit={message.author.id === me && !message.agent ? () => (editing = { id: message.id, body: message.body }) : undefined}
					ondelete={message.author.id === me ? () => void on.remove(message.id) : undefined}
				/>
			</span>
		{/if}
	</article>
{/snippet}

{#snippet fileThumb(file: ConversationFile)}
	{#if file.kind === "image"}
		<img class="h-full w-full object-cover" src={fileUrl(file.path)} alt="" loading="lazy" />
	{:else}
		<Icon name={file.kind === "link" ? "link" : file.kind === "video" ? "play" : "paperclip"} size={18} />
	{/if}
{/snippet}

{#snippet filesPanel()}
	<div class="flex flex-col gap-2 border-b border-line px-4 py-2">
		<div class="flex flex-wrap items-center gap-1" role="group" aria-label="Show" data-file-filters>
			{#each CONVERSATION_FILE_FILTERS as chip (chip.id)}
				<Button size="xs" variant={fileFilter === chip.id ? "secondary" : "ghost"} pressed={fileFilter === chip.id} onclick={() => (fileFilter = chip.id)} data-file-filter={chip.id}>{chip.label}{#if fileCounts[chip.id]}<span class="ml-1 text-(--text-2)">{fileCounts[chip.id]}</span>{/if}</Button>
			{/each}
			<span class="ml-auto flex gap-0.5" role="group" aria-label="Layout">
				<IconButton label="Grid" size={24} toggle active={fileLayout === "grid"} onclick={() => (fileLayout = "grid")} data-file-layout="grid"><Icon name="layout-grid" size={13} /></IconButton>
				<IconButton label="List" size={24} toggle active={fileLayout === "list"} onclick={() => (fileLayout = "list")} data-file-layout="list"><Icon name="list" size={13} /></IconButton>
			</span>
		</div>
		{#if pickedFiles.length}
			<div class="flex flex-wrap items-center gap-1.5 text-(length:--text-sm)/(--lh)" data-file-bulk>
				<span class="font-medium">{pickedFiles.length} picked</span>
				<UseInMenu {projects} name={`${pickedFiles.length} ${pickedFiles.length === 1 ? "file" : "files"}`} busy={!!fileUse.busy} onpick={useInPicked} />
				<Button size="xs" variant="ghost" onclick={attachPicked} data-file-attach>Attach to message</Button>
				<select class="rounded-(--r-2) border border-line bg-(--panel) px-1.5 py-0.5 text-(length:--text-sm)/(--lh)" aria-label="Send to" onchange={(event) => { const id = event.currentTarget.value; event.currentTarget.value = ""; if (id) void sendPicked(id); }} data-file-send>
					<option value="">Send to…</option>
					{#each sendTargets as target (target.id)}<option value={target.id}>{conversationLabel(target)}</option>{/each}
				</select>
				<a class="text-(length:--text-sm)/(--lh) text-accent-text hover:underline" href={`${base}/everything?path=${encodeURIComponent(filesFolder)}`} data-file-open-files>Open in Files</a>
				<Button size="xs" variant="ghost" onclick={() => (picked_files = [])}>Clear</Button>
			</div>
		{/if}
	</div>
	<div class="min-h-0 flex-1 overflow-y-auto px-4 py-3" data-scroll data-conversation-files={fileLayout}>
		{#if !shownFiles.length}
			<p class="text-(length:--text-md)/(--lh) text-(--text-2)">{files.length ? "No files of this kind." : "No files shared here yet. Drop one on the conversation to send it."}</p>
		{:else if fileLayout === "grid"}
			<div class="grid grid-cols-3 gap-2">
				{#each shownFiles as file (file.path)}
					<div class={cx("group/f relative flex flex-col overflow-hidden rounded border", previewPath === file.path ? "border-accent" : "border-line")} data-conversation-file={file.kind}>
						<button type="button" class="flex aspect-square items-center justify-center bg-(--hover) text-(--text-2)" onclick={() => (previewPath = previewPath === file.path ? null : file.path)} aria-label={`Preview ${file.name}`}>{@render fileThumb(file)}</button>
						<span class="truncate px-1.5 py-1 text-(length:--text-sm)/(--lh)">{file.name}</span>
						<input type="checkbox" class={cx("absolute left-1.5 top-1.5", !picked_files.includes(file.path) && "opacity-0 group-hover/f:opacity-100 max-sm:opacity-100")} checked={picked_files.includes(file.path)} onchange={() => togglePick(file.path)} aria-label={`Pick ${file.name}`} data-file-pick />
					</div>
				{/each}
			</div>
		{:else}
			<ul class="flex flex-col">
				{#each shownFiles as file (file.path)}
					<li class={cx("flex items-center gap-2 rounded px-1 py-1.5", previewPath === file.path && "bg-(--press)")} data-conversation-file={file.kind}>
						<input type="checkbox" checked={picked_files.includes(file.path)} onchange={() => togglePick(file.path)} aria-label={`Pick ${file.name}`} data-file-pick />
						<span class="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded bg-(--hover) text-(--text-2)">{@render fileThumb(file)}</span>
						<button type="button" class="min-w-0 flex-1 text-left" onclick={() => (previewPath = previewPath === file.path ? null : file.path)}>
							<span class="block truncate text-(length:--text-md)/(--lh)">{file.name}</span>
							<span class="block truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{file.by.name} · {relativeTime(file.at)}</span>
						</button>
					</li>
				{/each}
			</ul>
		{/if}
		{#if preview}
			<section class="mt-3 rounded border border-line" data-file-preview>
				<header class="flex items-center gap-2 border-b border-line px-3 py-2">
					<span class="min-w-0 flex-1 truncate text-(length:--text-md)/(--lh) font-medium">{preview.name}</span>
					{#if preview.kind === "link"}<a class="text-(length:--text-sm)/(--lh) text-accent-text hover:underline" href={preview.path} target="_blank" rel="noopener">Open</a>{:else}<a class="text-(length:--text-sm)/(--lh) text-accent-text hover:underline" href={`${base}/everything?path=${encodeURIComponent(preview.path)}`}>Open in Files</a>{/if}
				</header>
				{#if preview.kind === "image"}<img class="max-h-56 w-full object-contain" src={fileUrl(preview.path)} alt={preview.name} />{/if}
				<p class="px-3 pt-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-file-shared>Shared by {preview.by.name} in {where} · {relativeTime(preview.at)} · <button type="button" class="text-accent-text hover:underline" onclick={() => side("m", preview.messageId)}>Show message</button></p>
				{#if preview.kind !== "link" && previewLinks}
					<div data-file-used><EntityLinkedPanel state={previewLinks} title={preview.name} canEdit={session.canEdit} me={me} onopen={openLinked} /></div>
				{/if}
			</section>
		{/if}
	</div>
{/snippet}

<div class="flex min-h-0 min-w-0 flex-1" data-view="inbox">
	<!-- The list of conversations: not on a phone, nor in a pane too narrow for it beside the conversation. -->
	<aside class="flex w-64 shrink-0 flex-col gap-1 overflow-y-auto border-r border-line p-3 max-sm:hidden @max-xl/pane:hidden" aria-label="Conversations">
		<button type="button" class={cx("flex items-center gap-2 rounded px-2 py-1.5 text-left text-(length:--text-md)/(--lh)", !openId && "bg-(--press) font-medium")} onclick={() => go(null)}>
			<Icon name="bell" size={14} /> Inbox
		</button>
		<div class="mt-3 flex items-center justify-between px-2 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">
			<span>Messages</span>
			<span class="flex gap-0.5">
				<IconButton label="New message" size={24} onclick={() => startComposing("dm")}><Icon name="plus" size={14} /></IconButton>
				<IconButton label="New channel" size={24} onclick={() => startComposing("channel")}><Icon name="hash" size={14} /></IconButton>
			</span>
		</div>
		{#each messages?.conversations ?? [] as conversation (conversation.id)}
			<button
				type="button"
				class={cx("flex items-center gap-2 rounded px-2 py-1.5 text-left text-(length:--text-md)/(--lh)", conversation.id === openId && "bg-(--press)", conversation.unread > 0 && "font-semibold")}
				onclick={() => go(conversation.id)}
				data-conversation={conversation.id}
			>
				<Icon name={conversation.kind === "dm" ? "at" : conversation.kind === "project" ? "chat" : "hash"} size={14} />
				<span class="min-w-0 flex-1 truncate">{conversation.kind === "channel" ? conversation.name : conversationLabel(conversation)}</span>
				{#if conversation.unread > 0}<span class="rounded-full bg-accent px-1.5 text-(length:--text-sm)/(--lh) text-accent-contrast" data-unread>{conversation.unread}</span>{/if}
			</button>
		{:else}
			<p class="px-2 py-1 text-(length:--text-sm)/(--lh) text-(--text-2)">No conversations yet.</p>
		{/each}
	</aside>

	<div class="flex min-h-0 min-w-0 flex-1 flex-col">
		{#if composing}
			<div class="mx-auto flex w-full max-w-[640px] flex-col gap-3 px-6 pt-8">
				<PageHeader bold title={composing === "dm" ? "New message" : "New channel"} />
				{#if composing === "channel"}
					<TextField size="sm" ariaLabel="Channel name" placeholder="launch" value={channelName} oninput={(value) => (channelName = value)} />
				{/if}
				<TextField size="sm" ariaLabel="Find people" placeholder={composing === "dm" ? "To: type a name" : "Add people: type a name"} value={peopleQuery} oninput={(value) => (peopleQuery = value)} />
				<div class="flex flex-col gap-1" role="group" aria-label="People">
					{#each shownPeople as person (person.userId)}
						<label class="flex items-center gap-2 text-(length:--text-md)/(--lh)">
							<input type="checkbox" checked={picked.includes(person.userId)} onchange={(event) => (picked = event.currentTarget.checked ? [...picked, person.userId] : picked.filter((id) => id !== person.userId))} />
							<Avatar name={person.name} seed={person.userId} size={20} />
							{person.name}
						</label>
					{:else}
						<p class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-people-empty>{people.length ? "No one by that name." : "No one else is in this workspace yet."}</p>
					{/each}
				</div>
				<div class="flex gap-2">
					<Button variant="primary" size="sm" disabled={composing === "dm" ? !picked.length : !channelName.trim()} onclick={create} data-new-conversation-start>Start</Button>
					<Button variant="ghost" size="sm" onclick={() => (composing = null)}>Cancel</Button>
				</div>
			</div>
		{:else if view}
			<header class="flex flex-none items-center gap-2 border-b border-line px-6 py-3 pane-compact:px-3 pane-compact:py-1.5" data-conversation-head>
				<h1 class="min-w-0 truncate text-base font-semibold">{open ? conversationLabel(open) : ""}</h1>
				{#if open}<span class="whitespace-nowrap text-(length:--text-sm)/(--lh) text-(--text-2) pane-compact:hidden">{open.members.length} {open.members.length === 1 ? "person" : "people"}</span>{/if}
				<nav class="ml-auto flex min-w-0 flex-none items-center gap-1 pane-compact:flex-[0_1_auto] pane-compact:overflow-x-auto [&>*]:flex-none" aria-label="Conversation" data-conversation-tabs>
					<Button size="xs" variant={!tab ? "secondary" : "ghost"} pressed={!tab} onclick={() => side("p", null)} data-conversation-tab="messages">Messages</Button>
					{#each CONVERSATION_TABS as item (item.id)}
						{@const count = item.id === "files" ? files.length : item.id === "linked" ? linkedCount : pinned.length}
						<Button size="xs" variant={tab === item.id ? "secondary" : "ghost"} pressed={tab === item.id} onclick={() => side("p", tab === item.id ? null : item.id)} data-conversation-tab={item.id}>{item.label}{#if count}<span class="ml-1 text-(--text-2)">{count}</span>{/if}</Button>
					{/each}
					<Button size="xs" variant="ghost" onclick={() => conversationDock.dockBeside(view.id)} data-dock-beside><Icon name="panel-right" size={12} />Dock beside</Button>
				</nav>
			</header>
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div class={cx("min-h-0 flex-1 overflow-y-auto px-6 py-4 pane-compact:px-3", dropOver === "pane" && "bg-(--hover)")} data-scroll data-drop-pane ondragover={dragover("pane")} ondragleave={dragleave} ondrop={drop("pane")} onpointerover={chipOver} onpointerout={chipOut} onfocusin={chipFocus} onfocusout={() => mentions.hide()}>
				{#if dropOver === "pane"}
					<p class="pointer-events-none sticky top-0 z-10 mb-3 flex items-center gap-2 rounded-(--r-2) border border-dashed border-accent bg-(--panel) px-3 py-2 text-(length:--text-sm)/(--lh) text-fg" data-drop-hint="send"><Icon name="send" size={12} /> Drop to send it to {open ? conversationLabel(open) : "the conversation"}</p>
				{/if}
				{#if view.more}<Button variant="ghost" size="xs" onclick={() => view.load(view.messages[0]?.seq)}>Earlier messages</Button>{/if}
				{#each view.messages as message (message.id)}
					{@render messageRow(view, message, false)}
				{:else}
					{#if view.loaded}<p class="text-(length:--text-md)/(--lh) text-(--text-2)">No messages yet. Say hello.</p>{/if}
				{/each}
			</div>
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<footer class={cx("border-t border-line px-6 py-3", dropOver === "composer" && "bg-(--hover)")} data-drop-composer ondragover={dragover("composer")} ondragleave={dragleave} ondrop={drop("composer")}>
				{#if dropOver === "composer"}<p class="pointer-events-none mb-2 flex items-center gap-2 text-(length:--text-sm)/(--lh) text-fg" data-drop-hint="attach"><Icon name="paperclip" size={12} /> Drop to add it to your message</p>{/if}
				{#if view.error}<p class="mb-2 text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{view.error}</p>{/if}
				{#snippet quote()}
					{@const quoting = view.quoting!}
					{@const read = cards.message(quoting.id, quoting.label)}
					<QuotedMessage author={read.author.name || quoteLabelOf(quoting.label).author} where={read.where} when={read.when} excerpt={read.text} loading={read.loading} missing={read.missing} onremove={() => (view.quoting = null)} />
				{/snippet}
				{#snippet tray()}
					{#each view.files.items as item (item.id)}
						<StagedFileCard
							name={item.name}
							note={stagedNote(item.name, { size: item.size, pages: item.pages, rows: item.rows, pasted: item.pasted, progress: item.progress, error: item.error })}
							thumb={item.kind === "image" ? item.thumb : undefined}
							badge={fileBadge(item.name)}
							progress={item.progress}
							error={item.error}
							onremove={() => view.files.remove(item.id)}
							onretry={item.error ? () => view.files.retry(item.id) : undefined}
						/>
					{/each}
					{#if view.uploading}<span class="self-center text-(length:--text-sm)/(--lh) text-(--text-2)">Sending {view.uploading} dropped…</span>{/if}
				{/snippet}
				{#snippet referencing()}
					{#each draftRefs as ref (`${ref.kind}:${ref.id}`)}<MentionChip chip={mentions.chip(ref)} />{/each}
				{/snippet}
				<MessageComposer
					value={view.draft}
					placeholder={open ? `Message ${conversationLabel(open)}` : "Message"}
					mentions={atList}
					oninput={(value) => (view.draft = value)}
					onsend={() => void view.send()}
					onattach={(path, name) => void attachFile(view, path, name)}
					onattachmenu={(anchor) => (attachAnchor = attachAnchor ? null : anchor)}
					attachOpen={!!attachAnchor}
					hasFiles={view.attachments.length > 0}
					busy={view.files.uploading || view.sending}
					quote={view.quoting ? quote : undefined}
					tray={view.files.items.length || view.uploading ? tray : undefined}
					referencing={draftRefs.length ? referencing : undefined}
					{onpaste}
				/>
				<input bind:this={uploadInput} type="file" multiple class="hidden" onchange={uploadPicked} data-composer-upload />
				{#if attachAnchor}
					<ComposerAttachMenu anchor={attachAnchor} sources={attachFrom} label="Attach" note={null} onclose={() => (attachAnchor = null)}>
						{#snippet extra()}
							{#if recentPictures.length}
								<div class="my-1 h-px bg-line" role="separator"></div>
								<p class="m-0 px-2 pb-1 pt-1.5 text-(length:--text-sm)/(--lh) font-bold text-(--text-2)">Shared here recently</p>
								<div class="flex gap-1.5 px-2 pb-1" data-attach-recent>
									{#each recentPictures as file (file.path)}
										<button type="button" class="size-12 overflow-hidden rounded border border-line hover:border-accent" aria-label={`Attach ${file.name}`} onclick={() => ((attachAnchor = null), view.files.addPaths([{ name: file.name, path: file.path }]))}><img class="h-full w-full object-cover" src={fileUrl(file.path)} alt="" loading="lazy" /></button>
									{/each}
								</div>
							{/if}
							<p class="m-0 px-2 pb-1 pt-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)" data-attach-footnote>Or drop files anywhere on the conversation · paste a screenshot</p>
						{/snippet}
					</ComposerAttachMenu>
				{/if}
				{#if attachSources?.mode}
					<AttachPicker items={attachSources.items} target={attachSources.title} busyKey={attachSources.busyKey} error={attachSources.error} loading={attachSources.loading} onpick={(item) => void attachSources.pick(item)} onclose={() => attachSources.close()} />
				{/if}
			</footer>
		{:else}
			<div class="mx-auto flex w-full max-w-[820px] flex-col gap-4 overflow-y-auto px-10 pb-16 pt-8 max-sm:px-4" data-scroll>
				<PageHeader bold title="Inbox" description="Messages to you, mentions of you and comments on what you follow" />
				<div class="flex flex-wrap gap-2" role="group" aria-label="Show">
					{#each INBOX_FILTERS as chip (chip.id)}
						<Button size="xs" variant={filter === chip.id ? "secondary" : "ghost"} pressed={filter === chip.id} onclick={() => (filter = chip.id)}>{chip.label}</Button>
					{/each}
				</div>
				{#each inbox?.items ?? [] as item (item.ref + item.kind)}
					<button type="button" class={cx("flex gap-3 rounded px-2 py-2 text-left hover:bg-(--hover)", item.unread && "font-medium")} onclick={() => openItem(item)} data-inbox-item={item.kind}>
						<Avatar name={item.by?.name ?? "?"} seed={item.by?.id} size={24} />
						<span class="min-w-0 flex-1">
							<span class="block text-(length:--text-sm)/(--lh) text-(--text-2)">{item.kind === "mention" ? "Mentioned you" : item.kind === "comment" ? "Comment" : "Message"} · {item.place.title} · {relativeTime(item.at)}</span>
							<span class="block truncate text-(length:--text-md)/(--lh)">{plain(item.text)}</span>
						</span>
					</button>
				{:else}
					{#if inbox?.loaded}<p class="text-(length:--text-md)/(--lh) text-(--text-2)">Nothing here.</p>{/if}
				{/each}
			</div>
		{/if}
	</div>

	{#if view && !composing && (thread || about || tab)}
		<!-- The side panel shows one thing, with its title and a close button: a thread, one message's links and comments, or
		     the header's Files, Linked or Pinned. The header's sub-tabs choose it; the panel has no tabs of its own. -->
		{@const title = thread ? "Thread" : about ? "Message" : sidePanelLabel}
		<aside class={cx("flex min-h-0 shrink-0 flex-col border-l border-line bg-(--panel) max-md:absolute max-md:inset-0 max-md:z-20 max-md:w-auto @max-2xl/pane:absolute @max-2xl/pane:inset-0 @max-2xl/pane:z-20 @max-2xl/pane:w-auto", tab === "files" ? "w-[460px]" : "w-[380px]")} aria-label={title} data-side-panel={thread ? "thread" : about ? "message" : tab}>
			<header class="flex items-center gap-2 border-b border-line px-4 py-3">
				<h2 class="min-w-0 flex-1 truncate text-base font-semibold">{title} <span class="font-normal text-(--text-2)">· {where}</span></h2>
				<IconButton label="Close" size={24} onclick={() => side("t", null)}><Icon name="x" size={14} /></IconButton>
			</header>
			{#if tab === "files"}
				{@render filesPanel()}
			{:else if tab === "linked" && linked}
				<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
					<EntityLinkedPanel state={linked} title={where} canEdit={session.canEdit} me={me} onopen={openLinked} />
				</div>
			{:else if tab === "pinned"}
				<div class="min-h-0 flex-1 overflow-y-auto px-4 py-3" data-scroll data-pinned-list>
					{#each pinned as message (message.id)}
						{@render messageRow(view, message, true)}
					{:else}
						<p class="text-(length:--text-md)/(--lh) text-(--text-2)">Nothing pinned. Pin a message from its menu to keep it here.</p>
					{/each}
				</div>
			{:else if thread}
				<div class="min-h-0 flex-1 overflow-y-auto px-4 py-3">
					{#each thread.messages as message (message.id)}
						{@render messageRow(thread, message, true)}
						{#if message.id === threadId && thread.messages.length > 1}<div class="my-1 border-t border-line" aria-hidden="true"></div>{/if}
					{:else}
						{#if thread.loaded}<p class="text-(length:--text-md)/(--lh) text-(--text-2)">This message is gone.</p>{/if}
					{/each}
				</div>
				<footer class="border-t border-line px-4 py-3">
					{#if thread.error}<p class="mb-2 text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{thread.error}</p>{/if}
					<TextArea value={thread.draft} rows={1} autosize maxRows={6} ariaLabel="Reply" placeholder="Reply…" oninput={(value) => (thread.draft = value)} onkeydown={sendOnEnter(thread)} data={{ "data-thread-composer": "" }} />
					<label class="mt-2 flex items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)">
						<input type="checkbox" checked={thread.alsoInChannel} onchange={(event) => (thread.alsoInChannel = event.currentTarget.checked)} data-also-in-channel />
						Also send to {where}
					</label>
				</footer>
			{:else if about}
				<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
					{#if aboutMessage}
						<blockquote class="mx-4 mt-3 border-l-2 border-line pl-3 text-(length:--text-md)/(--lh) text-(--text-2)">
							<span class="block text-(length:--text-sm)/(--lh) font-medium text-fg">{aboutMessage.author.name}</span>
							<span class="line-clamp-4 whitespace-pre-wrap">{plain(aboutMessage.body)}</span>
						</blockquote>
					{/if}
					<EntityLinkedPanel state={about} title={aboutMessage ? `${aboutMessage.author.name}'s message` : "Message"} canEdit={session.canEdit} me={me} onopen={openLinked} />
				</div>
			{/if}
		</aside>
	{/if}
</div>

{#if mentions.anchor && mentions.view}
	<MentionPeek anchor={mentions.anchor} id={mentions.id} {...mentions.view} onopen={"ref" in (mentions.target ?? {}) ? () => mentions.open() : undefined} onenter={() => mentions.keep()} onleave={() => mentions.leave()} />
{/if}
