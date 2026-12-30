<script lang="ts">
	/*
	 * A doc of a library: its header (the library's name over the doc's, saved, "Add repo", "Add reference", "Chat N"
	 * while the chat column is hidden, who is here), the work started from it, its title (or, untitled, the names it
	 * suggests), and its page, which grows downwards. "Start work" floats over the bottom of the column; the page leaves room under its last line
	 * for it, so nothing written is ever behind it.
	 */
	import { isPaneFrame } from "#lib/workspace/pane.svelte.ts";
	import type { Snippet } from "svelte";
	import { AvatarStack, Button, dragKinds, Icon, IconButton, LinkedWorkBand, Menu, MenuItem, MenuDivider, ProjectContextBar, Segmented, Spinner, type LinkedWork, type ProjectContextChip } from "@yard/shared/ui";
	import type RichEditor from "#lib/editor/RichEditor.svelte";
	import { richEditor } from "#lib/editor/load.svelte.ts";
	const LoadedEditor = $derived(richEditor()); // ui-state: the editor, once its chunk has loaded
	import { relativeTime } from "#lib/workspace/time.ts";
	import { pageFragment } from "@yard/shared/canvas";
	import { fragmentToMarkdown } from "@yard/shared/doc";
	import { exportNote } from "#lib/files/export-markdown.ts";
	import { blockContextChip, type LibraryState } from "./library.svelte.ts";
	import type { DocPageState } from "./doc-page.svelte.ts";
	import type { SelectionActions } from "#lib/editor/selection-actions.ts";
	import type { DiscussedPassage } from "#lib/editor/discussed-passages.ts";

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
		/** A phone: the "Doc | Chat" switch under the context, with how many chats the doc has; `open` while the chats are shown. */
		chats?: { count: number; onopen: () => void; open?: boolean };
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
		/** Below the page: the doc's Linked panel. */
		footer?: Snippet;
		/** Comment, Task and Start a project on a selection in the doc. */
		selectionActions?: SelectionActions | null;
		/** Passages conversations discuss, marked in the text. */
		discussed?: readonly DiscussedPassage[] | null;
	}

	let { library, docState, people, saved, start, onstartwork, picked, phone = false, chats, chatHidden = null, linked = [], onshare, oninvite, shared = false, band, onagentchanges, footer, selectionActions = null, discussed = null }: Props = $props();

	const meta = $derived(library.current);
	const canvas = $derived(library.canvas);
	const untitled = $derived(!!meta && meta.naming !== "named");
	let titleInput = $state<HTMLInputElement>(); // ui-state: the title field's element
	let draftTitle = $state<string | null>(null); // ui-state: the title being typed, before it is saved
	let composerHeight = $state(0); // ui-state: measured size
	let menu = $state<HTMLElement | null>(null); // ui-state: the menu is open, hanging from this element
	let barWidth = $state(0); // ui-state: measured width
	/** Beside the chat column the header's buttons would squeeze the title out: Add repo and Add reference keep their icons. */
	const tight = $derived(barWidth > 0 && barWidth < 720);
	let now = $state(Date.now()); // ui-state: a clock tick for the countdown shown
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
	/** "You and Sam, started 2 days ago. 2 files placed in it." */
	const metaLine = $derived.by(() => {
		if (!meta) return "";
		const who = authors.charAt(0).toUpperCase() + authors.slice(1);
		const files = placed.length ? ` ${placed.length} file${placed.length === 1 ? "" : "s"} placed in it.` : "";
		return `${who}${meta.createdAt ? `, started ${relativeTime(meta.createdAt)}` : ""}.${files}`;
	});

	/** What the doc refers to, as chips: a repository says its branch, everything else its kind. */
	const contextChips = $derived.by((): ProjectContextChip[] => {
		if (!meta) return [];
		return library.referenced(meta.id).flatMap((id) => {
			const block = canvas.byId.get(id);
			return block ? [blockContextChip(block, library.titleOf(block), library.host.homeId(), !library.readOnly)] : [];
		});
	});

	/** A chip's ×: its cards, embeds and mentions leave the doc's text (a repository by its slug too), as one undo. */
	function removeFromContext(id: string) {
		const block = canvas.byId.get(id);
		const label = block ? library.titleOf(block) || "Untitled" : "It";
		const refs = [{ kind: "block", target: id }, ...(block?.type === "repo" && block.slug ? [{ kind: "repo", target: block.slug }] : [])];
		const gone = pageEditor?.removeReferences(refs) ?? 0;
		if (gone) docState.session.toast(`Took ${label} out of the context: ${gone === 1 ? "its mention left" : `its ${gone} mentions left`} the doc. Undo with ⌘Z.`);
	}
	/** A phone: the chips behind "Context, N items". */
	let contextOpen = $state(false); // ui-state: the context chips are open on a phone

	let pageEditor = $state<RichEditor>(); // ui-state: the editor component bound in the markup
	let editorBox = $state<HTMLElement>(); // ui-state: the editor box's element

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
	<!-- The page head: the doc's name (written in place), "Doc, saved", and what to do with it. -->
	<div class={["flex flex-none items-center border-b border-line bg-bg", phone ? "min-h-12 gap-1 py-1 pl-4 pr-1" : "min-h-14 gap-3 px-6 py-2 pane-compact:min-h-12 pane-compact:gap-2 pane-compact:px-3 pane-compact:py-1"]} bind:clientWidth={barWidth} data-doc-bar>
		<h1 class="sr-only" data-doc-crumb>{meta?.title || "Untitled"}</h1>
		<span class="flex min-w-0 flex-1 items-center gap-3">
			{#if meta}
				<input
					bind:this={titleInput}
					class={["m-0 min-w-[3ch] max-w-full flex-shrink truncate rounded-(--r-2) border-none bg-transparent p-0 font-bold outline-none [field-sizing:content] placeholder:text-(--text-2) focus-visible:focus-ring focus-visible:outline-offset-2", phone ? "text-h3" : "text-h2", untitled && !draftTitle ? "text-(--text-2)" : "text-fg"]}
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
			{/if}
			{#if !phone}<span class="flex-none whitespace-nowrap text-(length:--text-sm)/(--lh) text-(--text-2) pane-compact:sr-only" role="status" data-doc-saved>Doc, {saved.toLowerCase()}</span>{/if}
			{#if shared && meta}
				<button type="button" class="grid size-6 flex-none place-items-center rounded-(--r-2) border border-line bg-transparent p-0 text-(--text-2) hover:bg-(--hover) disabled:hover:bg-transparent" data-tip="Public link: anyone with the link can view this doc" aria-label="Public link" disabled={!onshare} data-doc-public-chip onclick={onshare}><Icon name="globe" size={14} /></button>
			{/if}
		</span>
		{#if picked?.count && !phone}
			<span class="flex-none text-(length:--text-sm)/(--lh) font-medium text-accent-text" data-picked-count>{picked.count} picked</span>
			<Button variant="ghost" size="sm" onclick={picked.onclear}><span data-picked-clear>Clear</span></Button>
		{/if}
		{#if !phone && people.length}<span class="flex flex-none pane-compact:hidden"><AvatarStack {people} /></span>{/if}
		{#if onshare && meta}<span class="flex-none max-sm:hidden pane-compact:hidden" data-doc-share><Button onclick={onshare}><Icon name="users" size={16} />Share</Button></span>{/if}
		{#if onstartwork && !library.readOnly && meta}
			<!-- Not the accent: the sidebar's New is the page's way in, and this one only starts it from the doc. -->
			{#if phone}
				<IconButton label="Start a project from this" size={44} data-doc-start-work data-start-work onclick={onstartwork}><Icon name="layers" size={18} /></IconButton>
			{:else}
				<span class="flex-none" data-doc-start-work data-start-work><Button onclick={onstartwork}><Icon name="layers" size={16} /><span class="pane-compact:sr-only">{tight ? "Project" : "Start a project from this"}</span></Button></span>
			{/if}
		{/if}
		{#if chatHidden && !phone}
			<span class="flex-none" data-doc-show-chat><Button title="Show the chat (⌘.)" onclick={chatHidden.onshow}><Icon name="message-square" size={16} /><span class="pane-compact:sr-only">Chat</span><span class="font-normal text-(--text-2)">{chatHidden.count}</span></Button></span>
		{/if}
		<IconButton label="More doc actions" variant={phone ? "bare" : "outline"} size={phone ? 44 : 36} haspopup="menu" expanded={!!menu} onclick={(event) => (menu = menu ? null : (event.currentTarget as HTMLElement))}><Icon name="ellipsis" size={16} /></IconButton>
	</div>
	{#if meta && !isPaneFrame()}
		<!-- The doc's context: what it refers to, so what an agent reads when work starts from it. Add mentions more at its end. -->
		<!-- The one context row (a project's, a sheet's): each chip's × takes it out of the doc's text. -->
		<ProjectContextBar
			chips={contextChips}
			data={{ "data-doc-context": contextChips.length }}
			onopen={(id) => library.openFile(id)}
			onremove={library.readOnly ? undefined : removeFromContext}
			onadd={library.readOnly ? undefined : () => pageEditor?.slashAtEnd()}
			open={contextOpen}
			ontoggle={() => (contextOpen = !contextOpen)}
			ondragover={(event) => {
				if (library.readOnly || !dragKinds(event.dataTransfer?.types).items) return;
				event.preventDefault();
				if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
			}}
			ondrop={(event) => void pageEditor?.dropAtEnd(event)}
		>
			{#snippet extra()}
				{#if !library.readOnly}
					<span class="flex-none" data-doc-add-repo><Button variant="ghost" title="Mention a repository of the workspace at the end of the doc: work started from the doc begins with the repositories it references" onclick={() => pageEditor?.pickRepoAtEnd()}><Icon name="book-marked" size={16} />Add repo</Button></span>
				{/if}
			{/snippet}
		</ProjectContextBar>
	{/if}
	{#if chats && meta}
		<!-- A phone: the doc or its chats, full screen. -->
		<div class="flex-none border-b border-line bg-bg px-4 py-2" data-doc-phone-switch>
			<Segmented
				label="Doc or chat"
				size="lg"
				class="w-full [&>button]:flex-1 [&>button]:justify-center"
				items={[
					{ value: "doc", label: "Doc" },
					{ value: "chat", label: chats.count ? `Chat ${chats.count}` : "Chat", title: "Chats on this doc", data: { "data-phone-chats": "" } },
				]}
				value={chats.open ? "chat" : "doc"}
				onchange={(next) => next === "chat" && chats.onopen()}
			/>
		</div>
	{/if}
	{#if band}{@render band()}{/if}

	<div class="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden" data-doc-scroll>
		{#if !meta}
			<div class="grid h-full place-items-center p-6 text-(length:--text-sm)/(--lh) text-(--text-2)" data-doc-state={library.migrating ? "migrating" : "loading"}>
				<span class="flex items-center gap-2"><Spinner size={14} />{library.migrating ? "Moving this library's tabs into docs…" : "Opening the doc…"}</span>
			</div>
		{:else}
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (the keyboard reaches the end of the text from inside it) -->
			<div class={["mx-auto flex min-h-full max-w-[760px] flex-col gap-1 pt-8", phone ? "px-4" : "px-6"]} style="padding-bottom:{composerHeight + 40}px" data-doc-body onclick={writeBelow}>
				<div class={phone ? "pl-0" : "pl-[50px]"}>
					{#if untitled && !library.readOnly}
						<div class="flex flex-wrap items-center gap-1.5 pb-3 text-(length:--text-sm)/(--lh) text-(--text-2)" data-doc-naming>
							<button type="button" class="inline-flex items-center gap-1 border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-(--text-2) hover:text-fg" onclick={() => titleInput?.focus()}><Icon name="pencil" size={12} />Name it</button>
							{#each meta.suggestions ?? [] as name, i (i)}
								<button type="button" class={["inline-flex h-6 items-center rounded-(--r-2) border px-2 text-(length:--text-sm)/(--lh)", i === 0 ? "border-accent-text bg-accent-subtle font-medium text-accent-text" : "border-line bg-(--panel) text-fg hover:bg-(--hover)"]} data-doc-suggestion={i} onclick={() => library.rename(meta.id, name)}>{name}</button>
							{/each}
							<IconButton label="Other names" size={24} onclick={() => void library.suggest(meta.id)}><Icon name="refresh-cw" size={12} /></IconButton>
							{#if meta.suggestions?.length}<span title="If you don't pick one, the first is used after 5 minutes" data-doc-auto>· auto in {autoIn} min</span>{:else}<span>· names come as you write</span>{/if}
						</div>
					{/if}
					<p class="m-0 pb-4 text-(length:--text-sm)/(--lh) text-(--text-2)" data-doc-meta>{metaLine}</p>
					<!-- The projects that read this doc: each one's state, how far it is, and Open project. -->
					<LinkedWorkBand items={linked} inline />
					{#if meta.archived}
						<p class="m-0 mb-2 flex items-center gap-2 rounded-(--r-2) bg-(--panel) px-3 py-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-doc-archived>
							<Icon name="archive" size={14} class="flex-none" /><span class="flex-1">This doc is archived: it is listed under "Archived", not with the library's docs.</span>
							{#if !library.readOnly}<button type="button" class="border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) font-medium text-fg hover:underline" onclick={() => library.archive(meta.id, false)}>Restore</button>{/if}
						</p>
					{/if}
					{#if whole}
						<p class="m-0 mb-2 flex items-center gap-2 rounded-(--r-2) bg-accent-subtle px-3 py-2 text-(length:--text-sm)/(--lh) text-accent-text" data-doc-whole>
							<Icon name="check" size={14} class="flex-none" />The whole doc is picked: {sections} section{sections === 1 ? "" : "s"} and the {placed.length} file{placed.length === 1 ? "" : "s"} placed in it. Untick it to pick single sections instead.
						</p>
					{/if}
				</div>
				{#key meta.id}
					<div class={phone ? "" : "pl-[50px]"} bind:this={editorBox}>
						{#if LoadedEditor}<LoadedEditor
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
							{selectionActions}
							{discussed}
						/>{/if}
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
				{#if footer}<div class={phone ? "" : "pl-[50px]"} data-doc-footer>{@render footer()}</div>{/if}
			</div>
		{/if}
	</div>

	{#if (start || unsent) && meta}
		<div class={["pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center", phone ? "px-2 pb-2" : "px-6 pb-5"]} data-doc-composer-dock>
			<!-- Only the button takes the pointer: the strip around it is the doc's, to click and drag in. -->
			<div class="flex w-full max-w-[720px] flex-col gap-2" bind:clientHeight={composerHeight}>
				{#if unsent}
					<div class="pointer-events-auto flex min-w-0 items-center gap-2 rounded-(--r-3) border border-accent-text bg-(--panel) py-2 pl-3 pr-2 shadow-overlay" role="status" data-doc-unsent-answers={unsent}>
						<Icon name="message-circle-question" size={14} class="flex-none text-accent-text" />
						<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) text-fg">
							{unsent} answer{unsent === 1 ? "" : "s"} not sent yet{#if stillOpen}<span class="text-(--text-2)"> · {stillOpen} question{stillOpen === 1 ? "" : "s"} still open</span>{/if}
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
		{#if onshare && phone}<MenuItem onselect={() => ((menu = null), onshare?.())}>Share…</MenuItem>{/if}
		{#if oninvite}<MenuItem onselect={() => ((menu = null), oninvite?.())}><span data-doc-invite>Invite people…</span></MenuItem>{/if}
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
