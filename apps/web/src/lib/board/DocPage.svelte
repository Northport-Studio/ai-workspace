<script lang="ts">
	/*
	 * A doc of a board: its breadcrumb and who is here, its title (or, untitled, the names it suggests), and its page,
	 * which grows downwards. The composer floats over the bottom of the column; the page leaves room under its last line
	 * for it, so nothing written is ever behind it.
	 */
	import type { Snippet } from "svelte";
	import { AvatarStack, Icon, IconButton, Menu, MenuItem, MenuDivider, Spinner } from "@yard/shared/ui";
	import RichEditor from "#lib/editor/RichEditor.svelte";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { pageFragment } from "@yard/shared/canvas";
	import type { BoardState } from "./board.svelte.ts";
	import type { DocPageState } from "./doc-page.svelte.ts";

	interface Props {
		board: BoardState;
		docState: DocPageState;
		/** Who has the board open, for the avatars. */
		people: { id: string; name: string }[];
		/** "Saved", "Saving…", "Offline". */
		saved: string;
		/** The composer, floating over the bottom of the column. */
		composer?: Snippet;
		/** What is ticked on the board: "N picked · Clear" in the bar. */
		picked?: { count: number; onclear: () => void };
		/** A phone: no breadcrumb row (the header says where), narrower margins. */
		phone?: boolean;
	}

	let { board, docState, people, saved, composer, picked, phone = false }: Props = $props();

	const meta = $derived(board.current);
	const canvas = $derived(board.canvas);
	const untitled = $derived(!!meta && meta.naming !== "named");
	let titleInput = $state<HTMLInputElement>();
	let draftTitle = $state<string | null>(null);
	let composerHeight = $state(0);
	let menu = $state<HTMLElement | null>(null);
	let now = $state(Date.now());
	$effect(() => {
		const timer = setInterval(() => (now = Date.now()), 20_000);
		return () => clearInterval(timer);
	});

	/** Minutes until the first suggestion is taken. */
	const autoIn = $derived(meta?.autoNameAt ? Math.min(5, Math.max(0, Math.ceil((Date.parse(meta.autoNameAt) - now) / 60_000))) : 5);
	const placed = $derived(meta ? board.placed(meta.id) : []);
	const sections = $derived.by(() => {
		if (!meta) return 0;
		void board.revision;
		const page = pageFragment(canvas.doc, meta.id);
		const nodes = page.toArray().map((node) => ("nodeName" in node ? (node as { nodeName: string }).nodeName : ""));
		const headings = nodes.filter((name) => name === "heading").length;
		// What stands before the first heading is a section of its own.
		return Math.max(1, headings + (nodes.length && nodes[0] !== "heading" ? 1 : 0));
	});
	// Said only when the whole doc was ticked by hand: the doc on screen is ticked by itself.
	const whole = $derived(!!meta && board.picked.isDoc(meta.id) && board.picked.auto !== meta.id);
	const authors = $derived.by(() => {
		const names = [...new Set(people.map((p) => p.name.split(" ")[0]!))];
		if (names.length <= 1) return "you";
		return `you and ${names.filter((n) => n !== docState.session.user.name.split(" ")[0]).slice(0, 2).join(" and ")}`;
	});

	let pageEditor = $state<RichEditor>();
	let editorBox = $state<HTMLElement>();

	/** A click in the empty space under the text (but inside the column) starts a line there to write in. */
	function writeBelow(event: MouseEvent) {
		if (board.readOnly || event.button !== 0 || !editorBox) return;
		const below = event.target instanceof HTMLElement && (event.target.hasAttribute("data-doc-body") || !!event.target.closest("[data-doc-below]"));
		if (!below) return;
		if (event.clientY <= editorBox.getBoundingClientRect().bottom) return;
		// Text selected by dragging down past the end stays selected.
		if (window.getSelection()?.isCollapsed === false) return;
		pageEditor?.writeBelow();
	}

	function commitTitle() {
		const value = draftTitle?.trim();
		draftTitle = null;
		if (meta && value && value !== meta.title) board.rename(meta.id, value);
	}
</script>

<section class="relative flex min-h-0 min-w-0 flex-1 flex-col bg-bg" aria-label={meta?.title || "Untitled"} data-doc-page={meta?.id}>
	{#if !phone}
		<div class="flex h-12 flex-none items-center gap-2 border-b border-line bg-bg px-4" data-doc-bar>
			<nav aria-label="Breadcrumb" class="flex min-w-0 items-center gap-1.5 text-small text-fg-muted">
				<span class="truncate">{board.host.boardName()}</span><span aria-hidden="true">/</span><span>Docs</span><span aria-hidden="true">/</span><span class={["truncate font-medium text-fg", untitled && "italic"]} data-doc-crumb>{meta?.title || "Untitled"}</span>
			</nav>
			<span class="flex-1"></span>
			{#if picked?.count}
				<span class="text-small font-medium text-accent-text" data-picked-count>{picked.count} picked</span>
				<button type="button" class="mr-2 border-none bg-transparent p-0 text-small font-medium text-fg hover:underline" data-picked-clear onclick={picked.onclear}>Clear</button>
			{/if}
			<span class="text-small text-fg-muted" role="status" data-doc-saved>{saved}</span>
			{#if people.length}<AvatarStack {people} />{/if}
			<IconButton label="More" onclick={(event) => (menu = event.currentTarget as HTMLElement)}><Icon name="dots" size={16} /></IconButton>
		</div>
	{/if}

	<div class="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden" data-doc-scroll>
		{#if !meta}
			<div class="grid h-full place-items-center p-6 text-small text-fg-muted" data-doc-state={board.migrating ? "migrating" : "loading"}>
				<span class="flex items-center gap-2"><Spinner size={14} />{board.migrating ? "Moving this board's tabs into docs…" : "Opening the doc…"}</span>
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
						readonly={board.readOnly}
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
					{#if untitled && !board.readOnly}
						<div class="flex flex-wrap items-center gap-1.5 pt-1 text-small text-fg-muted" data-doc-naming>
							<button type="button" class="inline-flex items-center gap-1 border-none bg-transparent p-0 text-small text-fg-muted hover:text-fg" onclick={() => titleInput?.focus()}><Icon name="pencil" size={12} />Name it</button>
							{#each meta.suggestions ?? [] as name, i (name)}
								<button type="button" class={["inline-flex h-6 items-center rounded-control border px-2 text-small", i === 0 ? "border-accent-text bg-accent-subtle font-medium text-accent-text" : "border-line bg-surface text-fg hover:bg-surface-hover"]} data-doc-suggestion={i} onclick={() => board.rename(meta.id, name)}>{name}</button>
							{/each}
							<IconButton label="Other names" size={24} onclick={() => void board.suggest(meta.id)}><Icon name="refresh" size={12} /></IconButton>
							{#if meta.suggestions?.length}<span title="If you don't pick one, the first is used after 5 minutes" data-doc-auto>· auto in {autoIn} min</span>{:else}<span>· names come as you write</span>{/if}
						</div>
					{/if}
					<p class="m-0 pb-3 pt-1 text-small text-fg-muted" data-doc-meta>
						A doc in {board.host.boardName()} · {authors}{meta.createdAt ? ` · started ${relativeTime(meta.createdAt)}` : ""}{placed.length ? ` · ${placed.length} file${placed.length === 1 ? "" : "s"} placed from the board` : ""}
					</p>
					{#if meta.archived}
						<p class="m-0 mb-2 flex items-center gap-2 rounded-control bg-surface px-3 py-2 text-small text-fg-muted" data-doc-archived>
							<Icon name="archive" size={14} class="flex-none" /><span class="flex-1">This doc is archived: it is listed under "Archived", not with the board's docs.</span>
							{#if !board.readOnly}<button type="button" class="border-none bg-transparent p-0 text-small font-medium text-fg hover:underline" onclick={() => board.archive(meta.id, false)}>Restore</button>{/if}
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
							editable={!board.readOnly}
							label={`Doc ${meta.title || "Untitled"}`}
							placeholder="Write, or type / for a block"
							page={docState.page}
							references={docState.references}
							files={docState.files}
						/>
					</div>
				{/key}
				<div class={["min-h-24 flex-1", !board.readOnly && "cursor-text"]} data-doc-below></div>
			</div>
		{/if}
	</div>

	{#if composer && meta}
		<div class={["pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center", phone ? "px-2 pb-2" : "px-6 pb-5"]} data-doc-composer-dock>
			<div class="pointer-events-auto w-full max-w-[720px]" bind:clientHeight={composerHeight}>{@render composer()}</div>
		</div>
	{/if}
</section>

{#if menu && meta}
	<Menu anchor={menu} placement="bottom-end" width={200} label="Doc" onclose={() => (menu = null)}>
		<MenuItem onselect={() => ((menu = null), titleInput?.focus())}>Rename</MenuItem>
		<MenuItem onselect={() => ((menu = null), board.picked.toggleDoc(meta.id))}>{board.picked.isDoc(meta.id) ? "Untick the whole doc" : "Tick the whole doc"}</MenuItem>
		{#if !board.readOnly}
			<MenuItem onselect={() => ((menu = null), board.archive(meta.id, !meta.archived))}>{meta.archived ? "Restore" : "Archive"}</MenuItem>
			<MenuDivider />
			<MenuItem tone="danger" onselect={() => ((menu = null), (board.deleting = meta))}>Delete…</MenuItem>
		{/if}
	</Menu>
{/if}
