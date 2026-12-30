<script lang="ts">
	/*
	 * A library on screen: the open doc (or, with none open, all docs and projects) with "Start work" floating over it, a
	 * file opened over it in the file dialog, and the chats on the right (hidden with ⌘.). Its docs are in the workspace sidebar's tree,
	 * under the library, and its files in the workspace's Files panel. On a phone the work composer is a bottom sheet and
	 * the chats full screen.
	 */
	import { projectsLinkedTo } from "#lib/container/project-page.ts";
	import { untrack } from "svelte";
	import type { LinkedWork } from "@yard/shared/ui";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import { containerProgress } from "#lib/container/progress.ts";
	import { projectGroup, projectStatus } from "#lib/workspace/project-groups.ts";
	import BoardSpecPanel from "#lib/canvas/BoardSpecPanel.svelte";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import type { LibraryState } from "./library.svelte.ts";
	import type { DocChatsState } from "./doc-chats.svelte.ts";
	import type { DocPageState } from "./doc-page.svelte.ts";
	import DocPage from "./DocPage.svelte";
	import DocShareDialog from "./DocShareDialog.svelte";
	import AgentChanges from "./AgentChanges.svelte";
	import { changeRuns } from "./agent-changes.svelte.ts";
	import StartProjectDialog from "./StartProjectDialog.svelte";
	import type { Reference } from "@yard/shared/doc";
	import type { SelectionActions } from "#lib/editor/selection-actions.ts";
	import { goto } from "$app/navigation";
	import { docsAppHref } from "./docs-app.ts";
	import { DocDiscussions } from "#lib/messages/doc-discussions.svelte.ts";
	import { DocEdits } from "#lib/chat/doc-edits.svelte.ts";

	import { sharedDocsOf } from "./doc-share.svelte.ts";
	import { copyText } from "#lib/format/nav.ts";
	import LibraryPageFrame, { type LibraryFrame } from "./LibraryPageFrame.svelte";
	import { activityText } from "@yard/shared/chat";
	import { Button, CommentThread, DialogHeader, InvestigationBar, LinkedPanel, Modal } from "@yard/shared/ui";
	import { canvasAttachmentHref, newThreadProps, threadProps, type CommentThings } from "#lib/comments/thread-items.ts";
	import { attachables } from "#lib/chat/attachables.ts";
	import LinkedAttach from "#lib/links/LinkedAttach.svelte";
	import { investigationOfDoc } from "#lib/workspace/investigations.ts";
	import { CONTINUE, type ContinueAs } from "#lib/workspace/investigation.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		library: LibraryState;
		page: DocPageState;
		chats: DocChatsState;
		phone: boolean;
	}

	let { session, library, page, chats, phone }: Props = $props();
	const investigationUi = $derived(session.investigation);

	// Another doc (one opened, or a new one) closes the file shown over the doc.
	let lastDoc: string | null | undefined;
	$effect(() => {
		const id = library.docId;
		if (lastDoc !== undefined && id !== lastDoc) untrack(() => library.closeFile());
		lastDoc = id;
	});

	// ── An investigation's doc: a bar under the header says how it stands, and offers what comes next ──
	/** The workspace's docs and canvas blocks a comment on this doc may attach, the doc itself left out. */
	function commentThings(docId: string): CommentThings {
		const found = attachables(
			{ kind: "project", id: null },
			{
				docs: library.docs.filter((d) => d.id !== docId),
				blocks: session.canvasBlocks ? { entries: session.canvasBlocks, sheetId: null, sheetName: "Canvas" } : null,
				// A comment attaches docs, blocks and files, not projects.
				projects: [],
			},
		);
		return { place: "In this workspace", ...found };
	}

	const investigation = $derived(investigationOfDoc(library.docId, session.sheets ?? null));

	/** A comment being started on the doc: the passage selected when Comment was pressed, "" for the whole doc. */
	let docQuote = $state<string | null>(null); // ui-state: a comment being started, before it is posted
	const quoteIn = (selector: string): string => {
		const selection = window.getSelection();
		const root = document.querySelector(selector);
		return selection && !selection.isCollapsed && root && selection.anchorNode && root.contains(selection.anchorNode) ? selection.toString().trim().slice(0, 300) : "";
	};

	// ── The doc's selection menu: Comment, Task, Start a project ──
	/** "Start a project" open on a passage; `done` hands the card (or null) back to the editor. */
	let starting = $state.raw<{ docId: string; quote: string; done: (card: Reference | null) => void } | null>(null); // ui-state: the passage "Start a project" is open on
	const selectionActions = $derived.by((): SelectionActions | null => {
		const docId = library.docId;
		const ws = session.workspace?.id;
		if (!docId || !ws || library.readOnly) return null;
		return {
			comment: (quote) => {
				docQuote = quote;
				queueMicrotask(() => document.querySelector("[data-doc-linked]")?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
			},
			// "Create issue" opens the doc in the Docs app, where an issue is one of the project's items; the folded
			// plan mod's tasks are no longer made from here. Nothing is put in this doc.
			task: async () => {
				const href = await docsAppHref(session.orgSlug, session.workspace?.slug ?? ws, docId).catch(() => null);
				if (!href) {
					session.toast("This doc has no page in the Docs app yet.", "error");
					return null;
				}
				session.toast("Opened in Docs: select the passage there to create an issue.");
				void goto(href);
				return null;
			},
			project: (quote) => new Promise<Reference | null>((done) => (starting = { docId, quote, done })),
			// "Quote in chat": offered while a conversation is docked beside the doc.
			quote: session.quotePassage ? (quote) => session.quotePassage?.({ text: quote, docId, docTitle: library.current?.title ?? "" }) : undefined,
		};
	});

	// The doc's Linked panel: what it mentions, what mentions it, what is attached to it.
	$effect(() => {
		void library.docId;
		void session.workspace?.id;
		return untrack(() => page.followLinked());
	});
	const linkedState = $derived(page.linked);
	// The passages messages quoted, marked in the doc with a pill to their conversation.
	const discussions = new DocDiscussions();
	$effect(() => {
		const incoming = linkedState?.links?.incoming ?? [];
		void discussions.update(incoming);
	});
	const investigationKey = $derived(investigation?.sheetId ?? null);
	$effect(() => {
		const sheetId = investigationKey;
		if (!sheetId) return;
		untrack(() => (investigationUi.open = { session, sheetId, doc: true }));
		return () => {
			if (investigationUi.open?.sheetId === sheetId) investigationUi.open = null;
		};
	});
	/** What its agent is doing right now, for the bar. */
	const investigationStep = $derived.by(() => {
		const last = investigation?.state === "running" && investigation.chatId ? session.chats.peek(investigation.chatId)?.live?.activity.at(-1) : undefined;
		return last ? activityText(last) : null;
	});
	/** "Ask again" on a failed investigation: the question goes to its chat once more. */
	function askAgain() {
		if (!investigation?.chatId) return;
		const chat = session.chats.controller(investigation.chatId, null);
		void chat.send(investigation.title, { ...(library.docId ? { docId: library.docId } : {}) }).then((ok) => {
			if (!ok) session.toast(chat.problem?.message ?? "The question could not be sent again.", "error");
		});
	}

	const openSpec = $derived.by(() => {
		const id = library.canvas.specs.openId;
		const block = id ? library.canvas.byId.get(id) : undefined;
		return block?.type === "spec" ? block : null;
	});

	// ── The doc's header: the work started from it, the chat column hidden or shown ──
	// The workspace's repositories, kept fresh for the doc's repository picker ("Add repo", "@").
	const sources = $derived(sourcesOf(session.workspace!.id));
	$effect(() => sources.use());
	/** Projects started from the doc, the active ones first. */
	const linked = $derived.by((): LinkedWork[] => {
		const docId = library.docId;
		if (!docId) return [];
		const rank = (group: string) => (group === "running" ? 0 : group === "needs_you" ? 1 : 2);
		return projectsLinkedTo(session.containers, "doc", docId)
			.sort((a, b) => rank(projectGroup(a)) - rank(projectGroup(b)) || b.updatedAt.localeCompare(a.updatedAt))
			.map((container) => {
				const status = projectStatus(container);
				const progress = containerProgress(container);
				return {
					id: container.id,
					title: container.title,
					state: status.label,
					tone: status.tone,
					progress: progress && progress.total > 0 ? progress.done / progress.total : null,
					step: progress && progress.total > 0 ? `step ${Math.min(progress.total, progress.done + 1)} of ${progress.total}` : undefined,
					onopen: () => session.openContainer(container.id, container.slug),
				};
			});
	});

	/** "Start work" in the doc's header: the composer opens with this doc (and its repositories) as chips. */
	const work = $derived(session.work);
	const startWork = $derived(!!work && !library.readOnly);
	// ── Share…: the doc's view-only link, for people outside the organization ──
	const shared = $derived(sharedDocsOf(session.workspace!.id));
	$effect(() => shared.use());
	const sharing = $derived(page.sharing);
	// ── Changes by agents: the doc's edits from every chat, read while the list is open ──
	let changesOf = $state<string | null>(null); // ui-state: the doc whose changes list is open
	const changes = untrack(() => new DocEdits(session.workspace!.id, (text, tone) => session.toast(text, tone)));
	$effect(() => {
		const id = changesOf;
		if (id) return untrack(() => changes.followDoc(id));
	});
	function openChat(chatId: string, frame: LibraryFrame) {
		changesOf = null;
		frame.showChats();
		chats.show({ kind: "chat", id: chatId });
	}
	async function copyShareLink(url: string) {
		if (await copyText(url)) session.toast("Link copied");
		else session.toast("Copy failed. Select the link and copy it by hand.", "error");
	}
	async function setShared(on: boolean) {
		if (!sharing || !(await sharing.setShared(on))) return;
		const url = sharing.info?.share?.url;
		if (on && url && (await copyText(url))) session.toast("Link copied: anyone with it can view this doc");
		else if (!on) session.toast("This doc is no longer shared");
	}

	function startDocWork() {
		work?.addDoc();
		work?.open();
	}
</script>

<LibraryPageFrame {session} {library} {phone} {chats} collapsible context={() => ({ docIds: library.docId ? [library.docId] : [] })} oninsert={library.current ? (id) => page.insert(id) : undefined} {cover} data={{ "data-library-shell": library.docId ?? "" }}>
	{#snippet children(frame: LibraryFrame)}
		{#if library.docId}
			<DocPage
				{library}
				docState={page}
				people={session.everyone}
				saved={frame.saved}
				{phone}
				chats={phone ? { count: frame.chatCount, onopen: frame.openChats, open: frame.chatsOpen } : undefined}
				picked={{ count: library.picked.count, onclear: () => library.picked.clear() }}
				chatHidden={frame.chatHidden ? { count: frame.chatCount, onshow: frame.showChats } : null}
				{linked}
				onstartwork={startWork ? startDocWork : undefined}
				onshare={session.canEdit && !library.readOnly ? () => page.openShare() : undefined}
				oninvite={session.canEdit ? () => session.openShare() : undefined}
				shared={shared.has(library.docId)}
				band={investigation ? investigationBand : undefined}
				onagentchanges={() => (changesOf = library.docId)}
				footer={linkedPanel}
				{selectionActions}
				discussed={discussions.passages}
			/>
			{#if starting}
				{@const open = starting}
				<StartProjectDialog
					{session}
					docId={open.docId}
					docTitle={library.current?.title ?? ""}
					quote={open.quote}
					onclose={(card) => {
						// `open` follows `starting`: take its `done` before the dialog is put away, or it is gone.
						const { done } = open;
						starting = null;
						done(card);
					}}
				/>
			{/if}
			{#if changesOf}
				<Modal width={560} label={`Agent changes to "${library.current?.title || "Untitled"}"`} onclose={() => (changesOf = null)}>
					<div class="contents" data-dialog="doc-agent-changes">
						<DialogHeader title="Agent changes" gap={8} />
						<AgentChanges
							runs={changeRuns(changes.edits)}
							loading={!changes.loaded}
							busy={changes.busy}
							canEdit={session.canEdit && !library.readOnly}
							onaccept={(id) => void changes.accept(id)}
							onreject={(id) => void changes.undo(id)}
							onundo={(id) => void changes.undo(id)}
							onacceptrun={(id) => void changes.acceptAll(id)}
							onopenrun={(chatId) => openChat(chatId, frame)}
						/>
					</div>
				</Modal>
			{/if}
		{/if}
	{/snippet}
</LibraryPageFrame>

{#snippet linkedPanel()}
	{#if linkedState}
		<LinkedPanel
			outgoing={linkedState.outgoing}
			incoming={linkedState.incoming}
			attached={linkedState.attached}
			loading={linkedState.loading}
			canEdit={session.canEdit && !library.readOnly}
			dropping={linkedState.dropping}
			ondetach={(row) => void linkedState?.detach(row)}
			onattach={() => linkedState?.pick()}
			subscribed={linkedState.subscription ? linkedState.subscription.subscribed : undefined}
			subscribedWhy={linkedState.subscribedWhy}
			onsubscribe={(on) => void linkedState?.setSubscribed(on)}
			{...linkedState.drop}
		>
			{#snippet comments()}
				{@const state = library.canvas.comments}
				{@const docId = library.docId!}
				{@const opts = { members: library.canvas.members ?? [], me: library.canvas.host.user.id, href: canvasAttachmentHref(library.canvas.host), things: commentThings(docId) }}
				{#each state.threadsOn(`doc:${docId}`) as thread (thread.id)}
					<CommentThread quote={thread.anchor.kind === "text" ? thread.anchor.quote : undefined} {...threadProps(state, thread, { ...opts, canWrite: !library.readOnly })} />
				{/each}
				{#if !library.readOnly}
					{#if docQuote === null}
						<div class="flex gap-2">
							<Button variant="ghost" size="sm" onclick={() => (docQuote = quoteIn("[data-doc-body]"))} data-doc-comment>Comment</Button>
						</div>
					{:else}
						<CommentThread {...newThreadProps(state, `new:doc:${docId}`, () => (docQuote ? { kind: "text", doc: "doc", docId, quote: docQuote } : { kind: "entity", ref: `doc:${docId}`, label: library.current?.title || "Untitled" }), { ...opts, quote: docQuote || undefined, onstarted: () => (docQuote = null) })} />
					{/if}
				{/if}
			{/snippet}
		</LinkedPanel>
		<LinkedAttach linked={linkedState} target={library.current?.title || "Untitled"} />
	{/if}
{/snippet}

{#snippet cover()}
	{#if openSpec}
		<!-- "Edit spec": the spec as a page over the doc, with the spec editor. -->
		<div class="absolute inset-0 z-20 flex flex-col bg-bg" data-spec-page>
			<BoardSpecPanel canvas={library.canvas} block={openSpec} variant="full" />
		</div>
	{/if}
{/snippet}

{#snippet investigationBand()}
	{#if investigation}
		<InvestigationBar
			doc
			state={investigation.state}
			step={investigationStep}
			blocks={investigation.blocksPosted}
			error={investigation.error}
			actions={session.canEdit ? CONTINUE.map((item) => ({ id: item.as, label: item.label, hint: item.hint.replace("this tab", "this doc") })) : []}
			busy={investigationUi.busy?.startsWith(`${investigation.sheetId}:`) ? investigationUi.busy.split(":")[1] : null}
			onaction={(id) => void investigationUi.continueAs(id as ContinueAs)}
			onaskagain={session.canEdit ? askAgain : undefined}
		/>
	{/if}
{/snippet}

{#if sharing}
	<DocShareDialog
		title={library.current?.title || "Untitled"}
		info={sharing.info}
		loading={sharing.loading}
		busy={sharing.busy}
		error={sharing.error}
		onshare={(on) => void setShared(on)}
		onreset={() => void sharing?.reset()}
		oncopy={(url) => void copyShareLink(url)}
		onclose={() => page.closeShare()}
	/>
{/if}

