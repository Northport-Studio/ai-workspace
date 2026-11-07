<script lang="ts">
	/*
	 * A doc of a library: its header (the library's name over the doc's, saved, "Add repo", "Add reference", "Chat N"
	 * while the chat column is hidden, who is here), the work started from it, its title (or, untitled, the names it
	 * suggests), and its page, which grows downwards. "Start work" floats over the bottom of the column; the page leaves room under its last line
	 * for it, so nothing written is ever behind it.
	 */
	import { isPaneFrame } from "#lib/workspace/pane.svelte.ts";
	import type { Snippet } from "svelte";
	import { AvatarStack, Button, dragKinds, Icon, IconButton, Menu, MenuItem, MenuDivider, ResourceChip, Spinner, type IconName, type LinkedWork } from "@yard/shared/ui";
	import type { EntityRef } from "@yard/shared/entity";
	import RichEditor from "#lib/editor/RichEditor.svelte";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { pageFragment } from "@yard/shared/canvas";
	import { fragmentToMarkdown } from "@yard/shared/doc";
	import { exportNote } from "#lib/files/export-markdown.ts";
	import { blockIcon, type LibraryState } from "./library.svelte.ts";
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
	}

	let { library, docState, people, saved, start, onstartwork, picked, phone = false, chats, chatHidden = null, linked = [], onshare, oninvite, shared = false, band }: Props = $props();

	const meta = $derived(library.current);
	const canvas = $derived(library.canvas);
	const untitled = $derived(!!meta && meta.naming !== "named");
	let titleInput = $state<HTMLInputElement>();
	let draftTitle = $state<string | null>(null);
	let composerHeight = $state(0);
	let menu = $state<HTMLElement | null>(null);
	let barWidth = $state(0);
	/** Beside the chat column the header's buttons would squeeze the title out: Add repo and Add reference keep their icons. */
	const tight = $derived(barWidth > 0 && barWidth < 720);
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
	/** "You and Sam, started 2 days ago. 2 files placed in it." */
	const metaLine = $derived.by(() => {
		if (!meta) return "";
		const who = authors.charAt(0).toUpperCase() + authors.slice(1);
		const files = placed.length ? ` ${placed.length} file${placed.length === 1 ? "" : "s"} placed in it.` : "";
		return `${who}${meta.createdAt ? `, started ${relativeTime(meta.createdAt)}` : ""}.${files}`;
	});

	/** What the doc refers to, as chips: a repository says its branch, everything else its kind. */
	const KIND: Partial<Record<string, string>> = { note: "note", image: "upload", file: "upload", link: "link", code: "code", repo: "repository", prototype: "prototype", spec: "spec", container: "project", tree: "tree", stat: "stat", goal: "goal" };
	const contextChips = $derived.by(() => {
		if (!meta) return [];
		return library.referenced(meta.id).flatMap((id) => {
			const block = canvas.byId.get(id);
			if (!block) return [];
			const label = library.titleOf(block) || "Untitled";
			const ref: EntityRef = { kind: "block", id, label, blockType: block.type, scope: { sheetId: library.host.homeId() } };
			const icon: IconName = blockIcon(block);
			return [{ id, ref, label, icon, note: block.type === "repo" ? block.branch || KIND.repo : (KIND[block.type] ?? block.type) }];
		});
	});
	/** A phone: the chips behind "Context, N items". */
	let contextOpen = $state(false);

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
	<!-- The page head: the doc's name (written in place), "Doc, saved", and what to do with it. -->
	<div class={["flex flex-none items-center border-b border-line bg-bg", phone ? "min-h-12 gap-1 py-1 pl-4 pr-1" : "min-h-14 gap-3 px-6 py-2"]} bind:clientWidth={barWidth} data-doc-bar>
		<h1 class="sr-only" data-doc-crumb>{meta?.title || "Untitled"}</h1>
		<span class="flex min-w-0 flex-1 items-center gap-3">
			{#if meta}
				<input
					bind:this={titleInput}
					class={["m-0 min-w-[3ch] max-w-full flex-shrink truncate rounded-control border-none bg-transparent p-0 font-bold outline-none [field-sizing:content] placeholder:text-fg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus", phone ? "text-h3" : "text-h2", untitled && !draftTitle ? "text-fg-muted" : "text-fg"]}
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
			{#if !phone}<span class="flex-none whitespace-nowrap text-small text-fg-muted" role="status" data-doc-saved>Doc, {saved.toLowerCase()}</span>{/if}
			{#if shared && meta}
				<button type="button" class="grid size-6 flex-none place-items-center rounded-control border border-line bg-transparent p-0 text-fg-muted hover:bg-surface-hover disabled:hover:bg-transparent" data-tip="Public link: anyone with the link can view this doc" aria-label="Public link" disabled={!onshare} data-doc-public-chip onclick={onshare}><Icon name="globe" size={14} /></button>
			{/if}
		</span>
		{#if picked?.count && !phone}
			<span class="flex-none text-small font-medium text-accent-text" data-picked-count>{picked.count} picked</span>
			<Button variant="ghost" size="sm" onclick={picked.onclear}><span data-picked-clear>Clear</span></Button>
		{/if}
		{#if !phone && people.length}<AvatarStack {people} />{/if}
		{#if onshare && meta}<span class="flex-none max-sm:hidden" data-doc-share><Button onclick={onshare}><Icon name="users" size={16} />Share</Button></span>{/if}
		{#if onstartwork && !library.readOnly && meta}
			<!-- Not the accent: the sidebar's New is the page's way in, and this one only starts it from the doc. -->
			{#if phone}
				<IconButton label="Start a project from this" size={44} data-doc-start-work data-start-work onclick={onstartwork}><Icon name="layers" size={18} /></IconButton>
			{:else}
				<span class="flex-none" data-doc-start-work data-start-work><Button onclick={onstartwork}><Icon name="layers" size={16} />{tight ? "Project" : "Start a project from this"}</Button></span>
			{/if}
		{/if}
		{#if chatHidden && !phone}
			<span class="flex-none" data-doc-show-chat><Button title="Show the chat (⌘.)" onclick={chatHidden.onshow}><Icon name="chat" size={16} />Chat<span class="font-normal text-fg-muted">{chatHidden.count}</span></Button></span>
		{/if}
		{#if chats}
			<button type="button" class="relative grid size-11 flex-none place-items-center rounded-control border-none bg-transparent text-fg hover:bg-surface-hover" aria-label={`Chats on this doc: ${chats.count}`} data-tip="Chats on this doc" data-phone-chats onclick={chats.onopen}>
				<Icon name="chat" size={18} />
				{#if chats.count}<span class="absolute right-0.5 top-0.5 grid min-w-5 place-items-center rounded-full bg-accent px-1 text-small font-semibold leading-5 text-accent-contrast">{chats.count}</span>{/if}
			</button>
		{/if}
		<IconButton label="More doc actions" variant={phone ? "bare" : "outline"} size={phone ? 44 : 36} haspopup="menu" expanded={!!menu} onclick={(event) => (menu = menu ? null : (event.currentTarget as HTMLElement))}><Icon name="dots" size={16} /></IconButton>
	</div>
	{#if meta && !isPaneFrame()}
		<!-- The doc's context: what it refers to, so what an agent reads when work starts from it. Add mentions more at its end. -->
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class={["flex flex-none flex-wrap items-center gap-2 border-b border-line bg-bg py-2 text-small", phone ? "px-4" : "px-6"]}
			role="group"
			aria-label="Context: what the agent reads"
			data-doc-context={contextChips.length}
			ondragover={(event) => {
				if (library.readOnly || !dragKinds(event.dataTransfer?.types).items) return;
				event.preventDefault();
				if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
			}}
			ondrop={(event) => void pageEditor?.dropAtEnd(event)}
		>
			{#if phone}
				<Button size="sm" haspopup="dialog" expanded={contextOpen} onclick={() => (contextOpen = !contextOpen)}><Icon name="paperclip" size={16} />Context, {contextChips.length} {contextChips.length === 1 ? "item" : "items"}<Icon name="chevron-down" size={16} class="text-fg-muted" /></Button>
			{:else}
				<span class="mr-1 flex-none font-medium text-fg-muted">Context</span>
			{/if}
			{#if !phone || contextOpen}
				{#each contextChips as chip (chip.id)}
					<ResourceChip ref={chip.ref} label={chip.label} icon={chip.icon} note={chip.note} title={`${chip.label}: open it`} onopen={() => library.openFile(chip.id)} class="min-w-0 flex-none" data-doc-context-chip={chip.id} />
				{/each}
				{#if !library.readOnly}
					<span class="flex-none" data-doc-add-reference><Button variant="ghost" size="sm" title="Add a reference at the end of the doc" onclick={() => pageEditor?.slashAtEnd()}><Icon name="plus" size={16} />Add</Button></span>
					<span class="flex-none" data-doc-add-repo><Button variant="ghost" size="sm" title="Mention a repository of the workspace at the end of the doc: work started from the doc begins with the repositories it references" onclick={() => pageEditor?.pickRepoAtEnd()}><Icon name="repo" size={16} />Add repo</Button></span>
					{#if !phone}<span class="min-w-0 truncate text-fg-muted" data-doc-context-hint>or drop anything here</span>{/if}
				{/if}
			{/if}
		</div>
	{/if}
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
					{#if untitled && !library.readOnly}
						<div class="flex flex-wrap items-center gap-1.5 pb-3 text-small text-fg-muted" data-doc-naming>
							<button type="button" class="inline-flex items-center gap-1 border-none bg-transparent p-0 text-small text-fg-muted hover:text-fg" onclick={() => titleInput?.focus()}><Icon name="pencil" size={12} />Name it</button>
							{#each meta.suggestions ?? [] as name, i (i)}
								<button type="button" class={["inline-flex h-6 items-center rounded-control border px-2 text-small", i === 0 ? "border-accent-text bg-accent-subtle font-medium text-accent-text" : "border-line bg-surface text-fg hover:bg-surface-hover"]} data-doc-suggestion={i} onclick={() => library.rename(meta.id, name)}>{name}</button>
							{/each}
							<IconButton label="Other names" size={24} onclick={() => void library.suggest(meta.id)}><Icon name="refresh" size={12} /></IconButton>
							{#if meta.suggestions?.length}<span title="If you don't pick one, the first is used after 5 minutes" data-doc-auto>· auto in {autoIn} min</span>{:else}<span>· names come as you write</span>{/if}
						</div>
					{/if}
					<p class="m-0 pb-4 text-small text-fg-muted" data-doc-meta>{metaLine}</p>
					{#if linked.length}
						<!-- The projects that read this doc: a link to each, its state in the tooltip. -->
						<p class="m-0 flex flex-wrap items-center gap-2 pb-4 text-small text-fg-muted" data-linked-work={linked.length}>
							Used by
							{#each linked as item (item.id)}
								<button type="button" class="inline-flex h-8 min-w-0 max-w-full items-center gap-2 rounded-control border border-line bg-transparent px-2 text-small font-medium text-fg hover:bg-surface-hover" data-tip={[item.state, item.step].filter(Boolean).join(", ")} aria-label={`${item.title}, ${item.state}`} data-linked-project={item.id} onclick={item.onopen}><Icon name="layers" size={16} class="flex-none" /><span class="truncate">{item.title}</span></button>
							{/each}
						</p>
					{/if}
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
	<Menu anchor={menu} placement="bottom-end" width={220} label="Doc" onclose={() => (menu = null)}>
		<MenuItem onselect={() => ((menu = null), titleInput?.focus())}>Rename</MenuItem>
		{#if onshare && phone}<MenuItem onselect={() => ((menu = null), onshare?.())}>Share…</MenuItem>{/if}
		{#if oninvite}<MenuItem onselect={() => ((menu = null), oninvite?.())}><span data-doc-invite>Invite people…</span></MenuItem>{/if}
		<MenuItem onselect={() => ((menu = null), library.picked.toggleDoc(meta.id))}>{library.picked.isDoc(meta.id) ? "Untick the whole doc" : "Tick the whole doc"}</MenuItem>
		<MenuDivider />
		<MenuItem onselect={() => ((menu = null), exportDoc("markdown"))}>Export as Markdown</MenuItem>
		<MenuItem onselect={() => ((menu = null), exportDoc("pdf"))}>Export as PDF</MenuItem>
		{#if !library.readOnly}
			<MenuItem onselect={() => ((menu = null), pageEditor?.collapseEmbeds(true))}>Collapse prototypes</MenuItem>
			<MenuItem onselect={() => ((menu = null), pageEditor?.collapseEmbeds(false))}>Expand prototypes</MenuItem>
			<MenuItem onselect={() => ((menu = null), library.archive(meta.id, !meta.archived))}>{meta.archived ? "Restore" : "Archive"}</MenuItem>
			<MenuDivider />
			<MenuItem tone="danger" onselect={() => ((menu = null), (library.deleting = meta))}>Delete…</MenuItem>
		{/if}
	</Menu>
{/if}
