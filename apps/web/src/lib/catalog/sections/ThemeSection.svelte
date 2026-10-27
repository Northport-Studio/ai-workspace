<script lang="ts">
	/*
	 * One "Just for fun" theme on its own: a miniature of the real workspace doc view (1440 x 900, the size of the approved prototype shots), built from the real
	 * components and the real DOM hooks, inside a wrapper that carries the theme's `data-skin`, one per scheme the
	 * theme has. Skin authors screenshot this page and target the same selectors the app renders:
	 *
	 *   top bar            AppTopBar.svelte  (TopNav, ContextSwitcher, search, PresenceStack, Invite, bell, AccountPanel)
	 *   left sidebar       WorkspaceNavHost -> WorkspaceNav (data-sidebar="left", data-sidebar-section, data-sidebar-nav)
	 *   doc column         DocShell -> DocPage.svelte (data-doc-page, data-doc-bar, data-doc-scroll, data-doc-body)
	 *   the doc's text     RichEditor (.paper-doc, ProseMirror) with the page's embeds (DocEmbed in .doc-cards / .doc-embed)
	 *   chat column        DocChats.svelte (data-doc-panel > data-doc-chats), ChatTabs, ChatMessage, ChatActionCard, Composer
	 *   composer dock      the work Composer in data-doc-composer-dock (DocPage's `start` slot)
	 *   footer             WorkspaceFooter -> FooterBar / FooterButton
	 *
	 * The theme's decoration is mounted where the real layout mounts it: the first child of the column that holds the
	 * page and the chat (routes/(app)/[org]/w/[workspace]/+layout.svelte). Everything here is static: no network, no
	 * session. The sections are listed from the theme registry (lib/themes/registry.ts).
	 */
	import * as Y from "yjs";
	import {
		AccountPanel,
		AvatarStack,
		Button,
		ChatActionCard,
		ChatMessage,
		ChatTabs,
		Composer,
		ContextSwitcher,
		FooterBar,
		FooterButton,
		Icon,
		IconButton,
		PresenceStack,
		TopNav,
		WorkspaceNav,
		type ChatTab,
		type ComposerChip,
		type DocEmbedData,
		type NavKindSection,
		type NavList,
		type RailFootItem,
		type RailPlace,
		type PresencePerson,
		type WorkMode,
	} from "@yard/shared/ui";
	import { applyMarkdownToFragment } from "@yard/shared/doc";
	import RichEditor from "#lib/editor/RichEditor.svelte";
	import type { EditorPage } from "#lib/editor/page-views.svelte.ts";
	import AgentReplyView from "#lib/chat/AgentReply.svelte";
	import ThemeDecor from "#lib/themes/ThemeDecor.svelte";
	import { themeById, type ThemeActions } from "#lib/themes/registry.ts";

	let { skin: id }: { skin: string } = $props();

	const skin = $derived(themeById(id));
	const schemes = $derived<("light" | "dark")[]>(skin?.scheme === "both" ? ["light", "dark"] : skin ? [skin.scheme] : []);
	let ready = $state(false);
	$effect(() => {
		ready = false;
		let live = true;
		void skin?.css().then(() => {
			if (live) ready = true;
		});
		return () => {
			live = false;
		};
	});

	/** The catalog's copy of a theme has no workspace to act on. */
	const actions: ThemeActions = { home: () => {}, deleteDoc: () => {} };
	const noop = () => {};
	const swatchNames = ["Ground", "Surface", "Accent"];
	const REPLY = "Done in round 2: the bar now sticks under the board header. Two screens changed, see `src/lib/board/Bar.svelte`.";

	// ── The doc: its text as the page stores it (markdown), and what the placed blocks show ──
	const SHOT = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100"><rect width="160" height="100" fill="gray" fill-opacity="0.12"/><rect x="8" y="8" width="36" height="84" fill="gray" fill-opacity="0.3"/><rect x="52" y="8" width="100" height="14" fill="gray" fill-opacity="0.3"/>${[0, 1, 2].map((i) => `<rect x="${52 + i * 34}" y="30" width="30" height="24" fill="gray" fill-opacity="0.22"/>`).join("")}</svg>`)}`;
	const MARKDOWN = [
		"Teams with big libraries delete assets one at a time. Let people select a batch and act on it: delete, move, tag. Undo covers every bulk action.",
		"",
		"- ⌘A selects every visible asset",
		"- The bar stays while the grid scrolls",
		"",
		"```cards",
		"[[block:note1]](Open questions)",
		"[[block:repo1]](northport/atlas)",
		"[[block:note2]](Tokens only)",
		"```",
		"",
		"## Prototype and checks",
		"",
		"```cards",
		"[[block:proto1]](Bulk bar)",
		"[[block:flow1]](Checkout API)",
		"[[block:proj1]](undo-for-deletes)",
		"```",
		"",
		"[[block:proto1]](Bulk bar)",
		"",
		"```cards",
		"[[block:link1]](Undo patterns)",
		"```",
		"",
	].join("\n");
	const EMBEDS: Record<string, DocEmbedData> = {
		note1: { id: "note1", kind: "note", icon: "note", label: "Note", by: "Alex", age: "1 h ago", title: "Open questions", text: "Does Undo cover moves? What about shared folders?" },
		repo1: { id: "repo1", kind: "repo", icon: "repo", label: "Repository", tag: "Repo", title: "northport/atlas", meta: "Repository · read-only clone at main" },
		note2: { id: "note2", kind: "note", icon: "note", label: "Note", by: "you", age: "3 d ago", title: "Tokens only", text: "Never raw hex. Ever." },
		proto1: {
			id: "proto1",
			kind: "prototype",
			icon: "grid",
			label: "Prototype",
			tag: "Prototype",
			thumb: SHOT,
			title: "Bulk bar",
			meta: "Prototype · round 2 · 3 screens",
			screens: [
				{ id: "a", name: "A · Sticky bar", src: SHOT, comments: 2 },
				{ id: "b", name: "B · Count of selected", src: SHOT, comments: 1 },
			],
			note: "Used whole: 2 kept screens and their 3 comments.",
		},
		flow1: { id: "flow1", kind: "other", icon: "activity", label: "Flow", by: "Agent", age: "every 5 min", title: "Checkout API", meta: "Passing · 142 ms" },
		proj1: { id: "proj1", kind: "project", icon: "layers", label: "Project", tag: "Project", title: "undo-for-deletes", meta: "Project · working · 3 of 5 steps", status: "Working 3/5" },
		link1: { id: "link1", kind: "link", icon: "link", label: "Link", by: "Sam", age: "2 d ago", title: "Undo patterns in file managers", meta: "uxpatterns.example", text: "How big libraries let you take back a bulk delete." },
	};
	const page: EditorPage = {
		embed: (blockId) => EMBEDS[blockId] ?? { id: blockId, kind: "missing", icon: "file", label: "Block", title: "Not on this board any more" },
		open: noop,
		ticked: () => false,
		tick: noop,
	};
	/** One collaborative fragment per scheme: the editor writes into what it is given, so none is shared. */
	function fragmentOf(): Y.XmlFragment {
		const doc = new Y.Doc();
		const fragment = doc.getXmlFragment("page");
		applyMarkdownToFragment(fragment, MARKDOWN);
		return fragment;
	}
	const fragments = $derived(Object.fromEntries(schemes.map((scheme) => [scheme, fragmentOf()])) as Record<"light" | "dark", Y.XmlFragment>);
	const author = { name: "Hannah", color: "var(--color-accent-text)" };

	// ── Top bar ──
	const people: PresencePerson[] = [
		{ id: "u1", name: "Alex Rivera", role: "Editor", where: "On the board" },
		{ id: "u2", name: "Sam Lee", role: "Editor", where: "In this doc" },
		{ id: "me", name: "Hannah Weber", role: "Owner", you: true },
	];
	let presenceOpen = $state(false);
	let accountOpen = $state(false);
	let switcherOpen = $state(false);
	let query = $state("");

	// ── Sidebar: the places, sections and rows WorkspaceNavHost builds ──
	const rail: RailPlace[] = [
		{ id: "home", label: "Home", icon: "home", href: "#home", badge: { kind: "warn", value: 2, label: "2 need you" } },
		{ id: "work", label: "Work", icon: "layers", href: "#work", badge: { kind: "count", value: 1, label: "1 working" } },
		{ id: "library", label: "Library", icon: "hash", href: "#library", current: true },
		{ id: "chats", label: "Chats", icon: "chat", href: "#chats" },
		{ id: "files", label: "Files", icon: "folder", href: "#files" },
		{ id: "live", label: "Live", icon: "activity", href: "#live", badge: { kind: "mark", label: "1 failing" } },
		{ id: "feedback", label: "Feedback", icon: "feedback", href: "#feedback", badge: { kind: "count", value: 5, label: "5 new" } },
	];
	const kinds: NavKindSection[] = [
		{
			id: "docs",
			label: "Docs",
			addLabel: "New doc",
			onadd: noop,
			items: [
				{ id: "d0", title: "Main", href: "#d0", icon: "file-text" },
				{ id: "d1", title: "Bulk select", href: "#d1", icon: "file-text", current: true, chats: 2 },
				{ id: "d2", title: "Launch plan", href: "#d2", icon: "file-text" },
				{ id: "d3", title: "UI rules", href: "#d3", icon: "file-text" },
			],
		},
		{ id: "prototypes", label: "Prototypes", addLabel: "New prototype", onadd: noop, items: [{ id: "p1", title: "Bulk bar", href: "#p1", icon: "monitor", kind: "prototype" }] },
		{
			id: "projects",
			label: "Work",
			addLabel: "New work",
			onadd: noop,
			items: [
				{ id: "c1", title: "undo-for-deletes", href: "#c1", icon: "layers", kind: "project", running: true },
				{ id: "c2", title: "bulk-select", href: "#c2", icon: "layers", kind: "project", note: { label: "Needs you", tone: "warn" } },
			],
		},
		{ id: "research", label: "Investigate", addLabel: "New investigation", onadd: noop, folded: true, items: [{ id: "r1", title: "How do teams undo?", href: "#r1", icon: "search", kind: "research" }] },
	];
	const list: NavList = { id: "library", title: "Library", sections: kinds };
	const foot: RailFootItem[] = [
		{ id: "repositories", label: "Repositories", icon: "repo" },
		{ id: "people", label: "People", icon: "users" },
		{ id: "settings", label: "Settings", icon: "gear" },
	];

	// ── Doc bar ──
	const avatars = [
		{ id: "u1", name: "Alex Rivera" },
		{ id: "u2", name: "Sam Lee" },
	];

	// ── Chat column ──
	const tabs: ChatTab[] = [
		{ id: "c1", label: "Bulk bar", owner: "Hannah", ownerId: "me", mine: true, running: true, closable: false },
		{ id: "c2", label: "Open questions", owner: "Alex", ownerId: "u1", mine: false },
	];
	const replyChips: ComposerChip[] = [{ id: "doc", label: "This doc", icon: "file-text", accent: true }];
	let reply = $state("");
	let ask = $state("");
	let mode = $state<WorkMode>("ask");
</script>

{#snippet bell()}
	<span class="relative flex flex-none" data-notifications data-unread="2">
		<button type="button" class="inline-grid size-10 flex-none place-items-center rounded-control border-none bg-transparent text-fg transition-colors duration-150 hover:bg-surface-hover" aria-label="Notifications, 2 unread" aria-haspopup="dialog" aria-expanded="false">
			<Icon name="bell" size={20} />
		</button>
		<span class="pointer-events-none absolute -right-0.5 top-0.5 grid h-5 min-w-5 place-items-center rounded-full border-2 border-bg bg-accent px-1 text-small font-bold leading-none text-accent-contrast" data-unread-dot aria-hidden="true">2</span>
	</span>
{/snippet}

{#if skin}
	<div class="flex flex-col gap-3" data-theme-section={skin.id}>
		<p class="m-0 text-body text-fg-muted">{skin.description}</p>
		<div class="flex flex-wrap items-center gap-3 text-small text-fg-muted">
			{#each skin.swatch as colour, i (i)}
				<span class="inline-flex items-center gap-1.5"><span class="size-5 rounded-control border border-line-strong" style:background={colour}></span>{swatchNames[i]}</span>
			{/each}
			<span>· {skin.scheme === "both" ? "own light and dark" : `${skin.scheme} only`}</span>
			{#if skin.voice}<span>· changes the voice of chat replies</span>{/if}
			{#if skin.decor}<span>· decoration around the doc</span>{/if}
		</div>
		{#if ready}
			{#each schemes as scheme (scheme)}
				<div class="max-w-full overflow-x-auto rounded-panel border border-line">
					<!-- The workspace page: what routes/(app)/[org]/w/[workspace]/+layout.svelte draws, at 1440 x 900. -->
					<div class={["theme-" + scheme, "relative flex h-[900px] w-[1440px] flex-none flex-col overflow-hidden bg-bg text-fg"]} data-skin={skin.id} data-theme={scheme} data-page="workspace" data-theme-sample={scheme}>
						<TopNav homeHref="#" menuOpen={false} onmenu={noop} onsearch={noop}>
							{#snippet switchers()}
								<ContextSwitcher
									org={{ id: "o1", name: "Northport" }}
									workspace="Asset library"
									open={switcherOpen}
									ontoggle={(open) => (switcherOpen = open)}
									orgs={[{ id: "o1", name: "Northport", href: "#", detail: "Admin · 3 workspaces", current: true }]}
									workspaces={[
										{ id: "w1", name: "Asset library", href: "#", current: true, detail: "3 projects · northport/atlas" },
										{ id: "w2", name: "Billing", href: "#", detail: "1 project" },
									]}
									allHref="#"
									{query}
									onquery={(q) => (query = q)}
									class="max-w-[440px]"
								/>
							{/snippet}
							{#snippet search()}
								<button type="button" class="inline-flex h-10 w-[300px] min-w-10 shrink items-center gap-2 rounded-control border border-line-strong bg-surface px-3 text-body text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg" aria-label="Search" data-top-search>
									<Icon name="search" size={16} class="flex-none" /><span class="min-w-0 flex-1 truncate whitespace-nowrap text-left">Search or jump to…</span><kbd class="flex-none rounded-control border border-line px-1.5 text-small">Ctrl K</kbd>
								</button>
							{/snippet}
							{#snippet actions()}
								<PresenceStack {people} oninvite={noop} open={presenceOpen} ontoggle={(open) => (presenceOpen = open)} />
								<span class="contents" data-invite><Button variant="secondary" size="md" onclick={noop}><Icon name="users" size={16} />Invite</Button></span>
								<span class="mx-1 h-6 w-px flex-none bg-line" aria-hidden="true"></span>
								{@render bell()}
								<AccountPanel
									user={{ id: "me", name: "Hannah Weber", email: "hannah@northport.example" }}
									org={{ id: "o1", name: "Northport", detail: "Owner · Team plan", seats: { used: 3, included: 5 } }}
									orgLinks={[{ id: "members", label: "Members", icon: "users", href: "#members" }]}
									links={[{ id: "profile", label: "Profile and account", icon: "user", href: "#profile" }]}
									theme={scheme}
									ontheme={noop}
									onselect={noop}
									onsignout={noop}
									open={accountOpen}
									ontoggle={(open) => (accountOpen = open)}
								/>
							{/snippet}
						</TopNav>

						<div class="relative flex min-h-0 flex-1" data-workspace-row>
							<WorkspaceNav open {rail} onplace={noop} {list} {foot} oncustomize={noop} onkindfold={noop} runner={{ label: "Runner connected", tone: "ok", title: "northport-gpu-01" }} onnavigate={noop} ontoggle={noop} toggleKeys={"Ctrl \\"} onstartwork={noop} startWorkKeys="Ctrl J" />

							<!-- The column of the page and the chat. The theme's decoration is its first child, as in the real layout. -->
							<div class="relative flex min-w-0 flex-1 flex-col">
								<ThemeDecor {skin} {actions} />
								<div class="relative flex min-h-0 min-w-0 flex-1 flex-col" data-content-frame>
									<div class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" data-content>
										<div class="relative flex min-h-0 min-w-0 flex-1" data-board-shell="d1">
											<div class="relative flex min-h-0 min-w-0 flex-1 flex-col">
												<!-- DocPage.svelte -->
												<section class="relative flex min-h-0 min-w-0 flex-1 flex-col bg-bg" aria-label="Bulk select" data-doc-page="d1">
													<div class="flex h-[60px] flex-none items-center gap-2 border-b border-line bg-bg px-4" data-doc-bar>
														<nav aria-label="Breadcrumb" class="flex min-w-0 flex-1 flex-col justify-center">
															<span class="flex min-w-0 items-center gap-1.5 text-small text-fg-muted"><Icon name="board" size={12} class="flex-none" /><span class="truncate">Board</span></span>
															<span class="flex min-w-0 items-center gap-2">
																<span class="min-w-0 truncate text-body font-semibold text-fg" data-doc-crumb>Bulk select</span>
																<span class="inline-flex h-6 flex-none items-center gap-1 rounded-full border border-line px-2 text-small text-fg-muted" role="status" data-doc-saved><Icon name="check" size={12} />Saved</span>
															</span>
														</nav>
														<button type="button" class="inline-flex h-9 flex-none items-center gap-1.5 rounded-control border-none bg-accent px-3 text-small font-medium text-accent-contrast hover:bg-accent-hover" data-doc-start-work data-start-work><Icon name="play" size={14} />Start work</button>
														<button type="button" class="inline-flex h-9 flex-none items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-small text-fg hover:bg-surface-hover" data-doc-add-repo><Icon name="repo" size={14} />Add repo</button>
														<button type="button" class="inline-flex h-9 flex-none items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-small text-fg hover:bg-surface-hover" data-doc-add-reference><Icon name="link" size={14} />Add reference</button>
														<AvatarStack people={avatars} />
														<IconButton label="More" size={32} onclick={noop}><Icon name="dots" size={16} /></IconButton>
													</div>

													<div class="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden" data-doc-scroll>
														<div class="mx-auto flex min-h-full max-w-[760px] flex-col gap-1 px-6 pt-8" style="padding-bottom:160px" data-doc-body>
															<div class="pl-[50px]">
																<input class="m-0 w-full border-none bg-transparent p-0 text-h2 font-bold text-fg outline-none placeholder:text-fg-muted placeholder:opacity-50" value="Bulk select" placeholder="Untitled" aria-label="Title" readonly data-doc-title />
																<p class="m-0 pb-3 pt-1 text-small text-fg-muted" data-doc-meta>A doc · you and Alex and Sam · started 2 h ago · 8 files placed in it</p>
															</div>
															<div class="pl-[50px]">
																{#key scheme}
																	<RichEditor fragment={fragments[scheme]} provider={null} user={author} editable={false} label="Doc Bulk select" placeholder="Write, or type / for a block" {page} />
																{/key}
															</div>
															<div class="min-h-24 flex-1" data-doc-below></div>
														</div>
													</div>

													<!-- The composer floating over the bottom of the column (DocPage's `start` slot; the work composer, open). -->
													<div class="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center px-6 pb-5" data-doc-composer-dock>
														<div class="w-full max-w-[720px]">
															<div class="pointer-events-auto w-full rounded-panel shadow-overlay" role="region" aria-label="Start work" data-work-dock="open">
																<Composer
																	variant="work"
																	value={ask}
																	placeholder="Ask about Bulk select, or tick something to ask about it"
																	attachments={[]}
																	oninput={(v) => (ask = v)}
																	onsend={noop}
																	onattach={noop}
																	onremoveattachment={noop}
																	chips={[{ id: "doc", label: "Bulk select and its…", icon: "file-text", accent: true }]}
																	onremovechip={noop}
																	onaddchip={noop}
																	modelLabel="Opus 5.5"
																	onpickmodel={noop}
																	dictation={{ listening: false, supported: true, ontoggle: noop }}
																	{mode}
																	onmode={(m) => (mode = m)}
																/>
															</div>
														</div>
													</div>
												</section>
											</div>

											<!-- The doc's chat column (DocShell's data-doc-panel around DocChats.svelte). -->
											<div class="relative flex min-h-0 flex-none" style:width="420px" data-doc-panel>
												<aside class="relative flex h-full min-h-0 w-full flex-col border-l border-line bg-surface" aria-label="Chats" data-doc-chats>
													<div class="flex flex-none items-center" data-doc-chat-tabs>
														<div class="min-w-0 flex-1">
															<ChatTabs {tabs} selected="c1" onselect={noop} onnew={noop} newAt="end" onhistory={noop} historyLabel="All chats by doc" oncollapse={noop} collapseShortcut="Ctrl ." tall />
														</div>
													</div>
													<div class="flex flex-none items-start gap-2 border-b border-line px-3 py-2 text-small text-fg-muted" data-chat-on-doc>
														<Icon name="file-text" size={12} class="mt-0.5 flex-none" /><span class="min-w-0 flex-1" data-chat-focus>Focused on this doc · reads the workspace, repos and files · edits the doc</span>
													</div>
													<div class="relative flex min-h-0 flex-1 flex-col" data-side-body="chat">
														<div class="flex min-h-0 flex-1 flex-col">
															<div class="relative flex min-h-0 flex-1 flex-col">
																<div class="min-h-0 flex-1 overflow-auto" data-chat-feed>
																	<div class="flex flex-col gap-[11px] p-[14px]">
																		<div class="group/sent relative" data-chat-message="user">
																			<ChatMessage role="user" text="Make the bulk bar sticky when the grid scrolls." author="Alex" authorId="u1" />
																		</div>
																		<div class="group/reply relative" data-chat-message="agent">
																			<AgentReplyView text={REPLY} voice={skin.voice} />
																		</div>
																		<div data-chat-actions>
																			<ChatActionCard
																				state="offer"
																				eyebrow="Write spec"
																				title="Bulk bar"
																				text="Sticky bar, count of selected assets, Delete with Undo. From this doc."
																				items={[
																					{ id: "b1", label: "Bulk select" },
																					{ id: "b2", label: "northport/atlas" },
																				]}
																				onitem={noop}
																				actions={[{ id: "create", label: "Write spec…", primary: true }]}
																				onaction={noop}
																			/>
																		</div>
																		<div class="group/sent relative" data-chat-message="user">
																			<ChatMessage role="user" text="Can it show how many are selected?" />
																		</div>
																		<div data-chat-message="system"><ChatMessage role="log" time="10:51" tone="accent" text="Stopped asking: the agent is working on round 3" /></div>
																	</div>
																</div>
															</div>
														</div>
													</div>
													<div class="flex flex-none flex-col border-t border-line p-3" data-chat-reply data-chat-drop>
														<Composer
															value={reply}
															placeholder="Reply in this chat"
															rows={1}
															maxHeight={200}
															modelLabel="Opus 5.5"
															attachments={[]}
															oninput={(v) => (reply = v)}
															onsend={noop}
															onattach={noop}
															onremoveattachment={noop}
															onpickmodel={noop}
															chips={replyChips}
															onremovechip={noop}
															onaddchip={noop}
															dictation={{ listening: false, supported: true, ontoggle: noop }}
														/>
													</div>
												</aside>
											</div>
										</div>
									</div>
								</div>
							</div>
						</div>

						<FooterBar>
							{#snippet left()}
								<span class="contents" data-footer-history><FooterButton label="b1599c5 on main" dot="accent" onclick={noop} /></span>
								<span class="contents" data-footer-unsaved><FooterButton label="3 unsaved" tone="warn" onclick={noop} /></span>
								<span class="contents" data-footer-files><FooterButton label="Files" onclick={noop} /></span>
								<FooterButton label="Git" onclick={noop} />
								<FooterButton label="Terminal" onclick={noop} />
							{/snippet}
							{#snippet right()}
								<FooterButton label="Send feedback" icon="feedback" onclick={noop} />
								<span class="contents" data-footer-runner><FooterButton label="northport-gpu-01" icon="server" mono onclick={noop} /></span>
								<span class="contents" data-footer-status data-load="normal"><FooterButton label="Connected" dot="ok" onclick={noop} /></span>
							{/snippet}
						</FooterBar>
					</div>
				</div>
			{/each}
		{/if}
	</div>
{/if}
