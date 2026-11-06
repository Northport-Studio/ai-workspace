<script lang="ts">
	/*
	 * A doc of a library: its header (the library's name over the doc's, saved, "Add repo", "Add reference", "Chat N"
	 * while the chat column is hidden, who is here), the work started from it, its title (or, untitled, the names it
	 * suggests), and its page, which grows downwards. "Start work" floats over the bottom of the column; the page leaves room under its last line
	 * for it, so nothing written is ever behind it.
	 */
	import { isPaneFrame } from "#lib/workspace/pane.svelte.ts";
	import type { Snippet } from "svelte";
	import { AvatarStack, Button, dragKinds, Icon, IconButton, LinkedWorkBand, Menu, MenuItem, MenuDivider, Spinner, type LinkedWork } from "@yard/shared/ui";
	import RichEditor from "#lib/editor/RichEditor.svelte";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { pageFragment } from "@yard/shared/canvas";
	import { fragmentToMarkdown } from "@yard/shared/doc";
	import { exportNote } from "#lib/files/export-markdown.ts";
	import type { LibraryState } from "./library.svelte.ts";
	import type { DocPageState } from "./doc-page.svelte.ts";

	interface Props {
		library: LibraryState;
		docState: DocPageState;
		/** Who has the library open, for the avatars. */
		people: { id: string; name: string }[];
		/** "Saved", "Saving…", "Offline". */
		saved: string;
		/** "Start work", floating over the bottom of the column. */
		start?: Snippet;
		/** "Start work" in the header: the work composer opens with this doc as a chip. */
		onstartwork?: () => void;
		/** What is ticked on the library: "N picked · Clear" in the bar. */
		picked?: { count: number; onclear: () => void };
		/** A phone: a shorter bar (the breadcrumb, the chats, ⋯), narrower margins. */
		phone?: boolean;
		/** A phone: the chats button, with how many the doc has. */
		chats?: { count: number; onopen: () => void };
		/** "Chat N" in the header, while the chat column is hidden: shows it again. */
		chatHidden?: { count: number; onshow: () => void } | null;
		/** The projects started from this doc, under the header. */
		linked?: LinkedWork[];
		/** "Share…" in the doc's menu, and the "Public link" chip: its view-only link. Left out for people who only view it. */
		onshare?: () => void;
		/** Invite: to the workspace, because everything in it is open to its members. */
		oninvite?: () => void;
		/** The doc has a live public link: a "Public link" chip in the header. */
		shared?: boolean;
		/** A bar under the header: an investigation's state, on the doc it answers in. */
		band?: Snippet;
		/** "Changes by agents…" in the doc's menu. */
		onagentchanges?: () => void;
	}

	let { library, docState, people, saved, start, onstartwork, picked, phone = false, chats, chatHidden = null, linked = [], onshare, oninvite, shared = false, band, onagentchanges }: Props = $props();

	const meta = $derived(library.current);
	const canvas = $derived(library.canvas);
	const untitled = $derived(!!meta && meta.naming !== "named");
	let titleInput = $state<HTMLInputElement>();
	let draftTitle = $state<string | null>(null);
	let composerHeight = $state(0);
	let menu = $state<HTMLElement | null>(null);
	let barWidth = $state(0);
	/** Beside the chat column the header's buttons would squeeze the title out: Add repo and Add reference keep their icons. */
	const tight = $derived(barWidth > 0 && barWidth < 900);
	let now = $state(Date.now());
	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 20_000);
		return () => clearInterval(timer);
	});

	/** Minutes until the first suggestion is taken. */
	const autoIn = $derived(meta?.autoNameAt ? Math.min(5, Math.max(0, Math.ceil((Date.parse(meta.autoNameAt) - now) / 60_000))) : 5);
	const placed = $derived(meta ? library.placed(meta.id) : []);
	const sections = $derived.by(() => {
		if (!meta) return 0;
		void library.revision;
		const page = pageFragment(canvas.doc, meta.id);
		const nodes = page.toArray().map((node) => ("nodeName" in node ? (node as { nodeName: string }).nodeName : ""));
		const headings = nodes.filter((name) => name === "heading").length;
		// What stands before the first heading is a section of its own.
		return Math.max(1, headings + (nodes.length && nodes[0] !== "heading" ? 1 : 0));
	});
	/** Picks of the agent's questions not sent to the chat yet, and how many of its questions are still open. */
	const unsent = $derived(meta ? docState.unsentAnswers(meta.id).length : 0);
	const stillOpen = $derived(meta && unsent ? docState.openQuestions(meta.id) : 0);
	const whole = $derived(!!meta && library.picked.isDoc(meta.id));
	const authors = $derived.by(() => {
		const names = [...new Set(people.map((p) => p.name.split(" ")[0]!))];
		if (names.length <= 1) return "you";
		return `you and ${names.filter((n) => n !== docState.session.user.name.split(" ")[0]).slice(0, 2).join(" and ")}`;
	});

	let pageEditor = $state<RichEditor>();
	let editorBox = $state<HTMLElement>();

	/** A click in the empty space under the text (but inside the column) starts a line there to write in. */
	function writeBelow(event: MouseEvent) {
		if (library.readOnly || event.button !== 0 || !editorBox) return;
		const below = event.target instanceof HTMLElement && (event.target.hasAttribute("data-doc-body") || !!event.target.closest("[data-doc-below]"));
		if (!below) return;
		if (event.clientY <= editorBox.getBoundingClientRect().bottom) return;
		// Text selected by dragging down past the end stays selected.
		if (window.getSelection()?.isCollapsed === false) return;
		pageEditor?.writeBelow();
	}

	/** The doc's text under its title, as a `.md` file or a PDF. */
	function exportDoc(as: "markdown" | "pdf") {
		if (!meta) return;
		const title = meta.title || "Untitled";
		exportNote(`# ${title}\n\n${fragmentToMarkdown(pageFragment(canvas.doc, meta.id))}`, title, as);
	}

	function commitTitle() {
		const value = draftTitle?.trim();
		draftTitle = null;
		if (meta && value && value !== meta.title) library.rename(meta.id, value);
	}
</script>

<section class="relative flex min-h-0 min-w-0 flex-1 flex-col bg-bg" aria-label={meta?.title || "Untitled"} data-doc-page={meta?.id}>
	<div class={["flex flex-none items-center border-b border-line bg-bg", phone ? "h-12 gap-1 pl-3 pr-1" : "h-[60px] gap-2 px-4"]} bind:clientWidth={barWidth} data-doc-bar>
		<nav aria-label="Breadcrumb" class="flex min-w-0 flex-1 flex-col justify-center">
			<span class="flex min-w-0 items-center gap-1.5 text-small text-fg-muted"><Icon name="file-text" size={12} class="flex-none" /><span class="truncate">Docs</span></span>
			<span class="flex min-w-0 items-center gap-2">
				<span class={["min-w-0 truncate text-body font-semibold text-fg", untitled && "italic"]} data-doc-crumb>{meta?.title || "Untitled"}</span>
				{#if !phone}<span class="inline-flex h-6 flex-none items-center gap-1 rounded-full border border-line px-2 text-small text-fg-muted" role="status" data-doc-saved>{#if saved === "Saved"}<Icon name="check" size={12} />{/if}{saved}</span>{/if}
				{#if shared && meta}
					<button type="button" class="grid size-6 flex-none place-items-center rounded-full border border-line bg-transparent p-0 text-fg-muted hover:bg-surface-hover disabled:hover:bg-transparent" title="Public link: anyone with the link can view this doc" aria-label="Public link" disabled={!onshare} data-doc-public-chip onclick={onshare}><Icon name="globe" size={12} /></button>
				{/if}
			</span>
		</nav>
		{#if picked?.count && !phone}
			<span class="text-small font-medium text-accent-text" data-picked-count>{picked.count} picked</span>
			<button type="button" class="mr-2 border-none bg-transparent p-0 text-small font-medium text-fg hover:underline" data-picked-clear onclick={picked.onclear}>Clear</button>
		{/if}
		{#if onshare && meta}<span class="flex-none max-sm:hidden" data-doc-share><Button variant="secondary" size="sm" onclick={onshare}><Icon name="link" size={14} />Share</Button></span>{/if}
		{#if oninvite && meta}<span class="flex-none max-sm:hidden" data-doc-invite><Button variant="secondary" size="sm" onclick={oninvite}><Icon name="user" size={14} />Invite</Button></span>{/if}
		{#if onstartwork && !library.readOnly && meta}
			<!-- Not the accent: the sidebar's New project is the page's way in, and this one only starts it from the doc. -->
			<button type="button" class="inline-flex h-9 flex-none items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-small text-fg hover:bg-surface-hover" aria-label="New project" title="New project from this doc" data-doc-start-work data-start-work onclick={onstartwork}><Icon name="play" size={14} />{phone ? "" : "New project"}</button>
		{/if}
		<!-- In a pane there is no room for these: Expand has them. -->
		{#if !phone && !library.readOnly && meta && !isPaneFrame()}
			<button type="button" class="inline-flex h-9 flex-none items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-small text-fg hover:bg-surface-hover" title="Mention a repository of the workspace at the end of the doc: work started from the doc begins with the repositories it references" aria-label="Add repo" data-doc-add-repo onclick={() => pageEditor?.pickRepoAtEnd()}><Icon name="repo" size={14} />{#if !tight}Add repo{/if}</button>
			<button type="button" class="inline-flex h-9 flex-none items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-small text-fg hover:bg-surface-hover" title="Add reference" aria-label="Add reference" data-doc-add-reference onclick={() => pageEditor?.slashAtEnd()}><Icon name="link" size={14} />{#if !tight}Add reference{/if}</button>
		{/if}
		{#if chatHidden && !phone}
			<button type="button" class="inline-flex h-9 flex-none items-center gap-1.5 rounded-control border border-line-strong bg-surface px-3 text-small text-fg hover:bg-surface-hover" title="Show the chat (⌘.)" data-doc-show-chat onclick={chatHidden.onshow}><Icon name="chat" size={14} />Chat<span class="text-fg-muted">{chatHidden.count}</span></button>
		{/if}
		{#if !phone && people.length}<AvatarStack {people} />{/if}
		{#if chats}
			<button type="button" class="relative grid size-11 flex-none place-items-center rounded-control border-none bg-transparent text-fg" aria-label={`Chats on this doc: ${chats.count}`} data-phone-chats onclick={chats.onopen}>
				<Icon name="chat" size={18} />
				{#if chats.count}<span class="absolute right-0.5 top-0.5 grid min-w-5 place-items-center rounded-full bg-accent px-1 text-small font-semibold leading-5 text-accent-contrast">{chats.count}</span>{/if}
			</button>
		{/if}
		<IconButton label="More" size={phone ? 44 : 32} onclick={(event) => (menu = event.currentTarget as HTMLElement)}><Icon name="dots" size={16} /></IconButton>
	</div>
	<LinkedWorkBand items={linked} />
	{#if band}{@render band()}{/if}

	<div class="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden" data-doc-scroll>
		{#if !meta}
			<div class="grid h-full place-items-center p-6 text-small text-fg-muted" data-doc-state={library.migrating ? "migrating" : "loading"}>
				<span class="flex items-center gap-2"><Spinner size={14} />{library.migrating ? "Moving this library's tabs into docs…" : "Opening the doc…"}</span>
			</div>
		{:else}
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (the keyboard reaches the end of the text from inside it) -->
			<div class={["mx-auto flex min-h-full max-w-[760px] flex-col gap-1 pt-8", phone ? "px-4" : "px-6"]} style="padding-bottom:{composerHeight + 40}px" data-doc-body onclick={writeBelow}>
				<div class={phone ? "pl-0" : "pl-[50px]"}>
					<input
						bind:this={titleInput}
						class={["m-0 w-full border-none bg-transparent p-0 text-h2 font-bold outline-none placeholder:text-fg-muted placeholder:opacity-50", untitled && !draftTitle ? "text-fg-muted" : "text-fg"]}
						value={draftTitle ?? (untitled ? "" : meta.title)}
						placeholder="Untitled"
						aria-label="Title"
						readonly={library.readOnly}
						data-doc-title
						oninput={(event) => (draftTitle = (event.currentTarget as HTMLInputElement).value)}
						onblur={commitTitle}
						onkeydown={(event) => {
							if (event.key === "Enter") (event.currentTarget as HTMLInputElement).blur();
							if (event.key === "Escape") {
								draftTitle = null;
								(event.currentTarget as HTMLInputElement).blur();
							}
						}}
					/>
					{#if untitled && !library.readOnly}
						<div class="flex flex-wrap items-center gap-1.5 pt-1 text-small text-fg-muted" data-doc-naming>
							<button type="button" class="inline-flex items-center gap-1 border-none bg-transparent p-0 text-small text-fg-muted hover:text-fg" onclick={() => titleInput?.focus()}><Icon name="pencil" size={12} />Name it</button>
							{#each meta.suggestions ?? [] as name, i (i)}
								<button type="button" class={["inline-flex h-6 items-center rounded-control border px-2 text-small", i === 0 ? "border-accent-text bg-accent-subtle font-medium text-accent-text" : "border-line bg-surface text-fg hover:bg-surface-hover"]} data-doc-suggestion={i} onclick={() => library.rename(meta.id, name)}>{name}</button>
							{/each}
							<IconButton label="Other names" size={24} onclick={() => void library.suggest(meta.id)}><Icon name="refresh" size={12} /></IconButton>
							{#if meta.suggestions?.length}<span title="If you don't pick one, the first is used after 5 minutes" data-doc-auto>· auto in {autoIn} min</span>{:else}<span>· names come as you write</span>{/if}
						</div>
					{/if}
					<p class="m-0 pb-3 pt-1 text-small text-fg-muted" data-doc-meta>
						A doc · {authors}{meta.createdAt ? ` · started ${relativeTime(meta.createdAt)}` : ""}{placed.length ? ` · ${placed.length} file${placed.length === 1 ? "" : "s"} placed in it` : ""}
					</p>
					{#if meta.archived}
						<p class="m-0 mb-2 flex items-center gap-2 rounded-control bg-surface px-3 py-2 text-small text-fg-muted" data-doc-archived>
							<Icon name="archive" size={14} class="flex-none" /><span class="flex-1">This doc is archived: it is listed under "Archived", not with the library's docs.</span>
							{#if !library.readOnly}<button type="button" class="border-none bg-transparent p-0 text-small font-medium text-fg hover:underline" onclick={() => library.archive(meta.id, false)}>Restore</button>{/if}
						</p>
					{/if}
					{#if whole}
						<p class="m-0 mb-2 flex items-center gap-2 rounded-control bg-accent-subtle px-3 py-2 text-small text-accent-text" data-doc-whole>
							<Icon name="check" size={14} class="flex-none" />The whole doc is picked: {sections} section{sections === 1 ? "" : "s"} and the {placed.length} file{placed.length === 1 ? "" : "s"} placed in it. Untick it to pick single sections instead.
						</p>
					{/if}
				</div>
				{#key meta.id}
					<div class={phone ? "" : "pl-[50px]"} bind:this={editorBox}>
						<RichEditor
							bind:this={pageEditor}
							fragment={pageFragment(canvas.doc, meta.id)}
							provider={canvas.provider}
							user={canvas.user}
							editable={!library.readOnly}
							label={`Doc ${meta.title || "Untitled"}`}
							placeholder="Write, or type / for a block"
							page={docState.page}
							references={docState.references}
							files={docState.files}
						/>
					</div>
				{/key}
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					class={["min-h-24 flex-1", !library.readOnly && "cursor-text"]}
					data-doc-below
					ondragover={(event) => {
						if (library.readOnly || !dragKinds(event.dataTransfer?.types).items) return;
						event.preventDefault();
						if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
					}}
					ondrop={(event) => void pageEditor?.dropAtEnd(event)}
				></div>
			</div>
		{/if}
	</div>

	{#if (start || unsent) && meta}
		<div class={["pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center", phone ? "px-2 pb-2" : "px-6 pb-5"]} data-doc-composer-dock>
			<!-- Only the button takes the pointer: the strip around it is the doc's, to click and drag in. -->
			<div class="flex w-full max-w-[720px] flex-col gap-2" bind:clientHeight={composerHeight}>
				{#if unsent}
					<div class="pointer-events-auto flex min-w-0 items-center gap-2 rounded-panel border border-accent-text bg-surface py-2 pl-3 pr-2 shadow-overlay" role="status" data-doc-unsent-answers={unsent}>
						<Icon name="question" size={14} class="flex-none text-accent-text" />
						<span class="min-w-0 flex-1 truncate text-small text-fg">
							{unsent} answer{unsent === 1 ? "" : "s"} not sent yet{#if stillOpen}<span class="text-fg-muted"> · {stillOpen} question{stillOpen === 1 ? "" : "s"} still open</span>{/if}
						</span>
						<Button variant="primary" size="sm" loading={docState.sending} disabled={docState.sending} onclick={() => void docState.sendAnswers(meta.id)}>Send {unsent === 1 ? "answer" : "answers"}</Button>
					</div>
				{/if}
				{#if start}{@render start()}{/if}
			</div>
		</div>
	{/if}
</section>

{#if menu && meta}
	<Menu anchor={menu} placement="bottom-end" width={240} label="Doc" onclose={() => (menu = null)}>
		<MenuItem onselect={() => ((menu = null), titleInput?.focus())}>Rename</MenuItem>
		<MenuItem onselect={() => ((menu = null), library.picked.toggleDoc(meta.id))}>{library.picked.isDoc(meta.id) ? "Untick the whole doc" : "Tick the whole doc"}</MenuItem>
		<MenuDivider />
		<MenuItem onselect={() => ((menu = null), exportDoc("markdown"))}>Export as Markdown</MenuItem>
		<MenuItem onselect={() => ((menu = null), exportDoc("pdf"))}>Export as PDF</MenuItem>
		{#if onagentchanges}
			<MenuDivider />
			<MenuItem onselect={() => ((menu = null), onagentchanges())}>Changes by agents…</MenuItem>
		{/if}
		{#if !library.readOnly}
			<MenuDivider />
			<!-- How agents' edits to this doc land; the workspace's setting is in Settings → Agents. -->
			<MenuItem checked={!meta.agentEdits} onselect={() => ((menu = null), library.setAgentEdits(meta.id, null))}>Agent edits: as the workspace</MenuItem>
			<MenuItem checked={meta.agentEdits === "ask"} onselect={() => ((menu = null), library.setAgentEdits(meta.id, "ask"))}>Agent edits: ask me first</MenuItem>
			<MenuItem checked={meta.agentEdits === "direct"} onselect={() => ((menu = null), library.setAgentEdits(meta.id, "direct"))}>Agent edits: apply directly</MenuItem>
			<MenuDivider />
			<MenuItem onselect={() => ((menu = null), pageEditor?.collapseEmbeds(true))}>Collapse prototypes</MenuItem>
			<MenuItem onselect={() => ((menu = null), pageEditor?.collapseEmbeds(false))}>Expand prototypes</MenuItem>
			<MenuItem onselect={() => ((menu = null), library.archive(meta.id, !meta.archived))}>{meta.archived ? "Restore" : "Archive"}</MenuItem>
			<MenuDivider />
			<MenuItem tone="danger" onselect={() => ((menu = null), (library.deleting = meta))}>Delete…</MenuItem>
		{/if}
	</Menu>
{/if}
