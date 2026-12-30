<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** What a row of the sidebar's groups stands for. */
	export type NavItemKind = "doc" | "prototype" | "project" | "research" | "canvas" | "block" | "file" | "repo" | "goal" | "monitor" | "app" | "insight" | "chat" | "view" | "action" | "mod" | "computer";

	/** Somewhere "Reference in…" can put the item: a doc, by its group ("Open now", "On Development"). */
	export interface NavItemTarget {
		id: string;
		title: string;
		kind: NavItemKind;
		icon: IconName;
		/** The heading it is listed under: "Open now", "Docs". */
		group: string;
		/** The few words at the right of its row; its kind when left out (none for a doc). */
		detail?: string;
	}

	/** One line of what the menu's head tells about the item: "Status · Working", "Repositories · web, api". */
	export interface NavItemFact {
		label: string;
		value: string;
	}

	export const NAV_ITEM_KIND: Record<NavItemKind, string> = { doc: "Doc", prototype: "Prototype", project: "Project", research: "Research project", canvas: "Canvas", block: "Block", file: "File", repo: "Repository", goal: "Goal", monitor: "Monitor", app: "App", insight: "Insights", chat: "Chat", view: "View", action: "Action", mod: "Mod", computer: "Computer" };
</script>

<script lang="ts">
	/*
	 * The ⋯ menu of a doc, prototype, project, research or goal row in the sidebar, and the right-click menu of the same
	 * things wherever they are shown (Home's lists among them). Its head says what the item is, with a line of its words
	 * (`summary`) and its facts (`facts`: where it stands, who started it, when); three tiles start something from it
	 * (work, a chat on it, a tab beside); "Use it as context" adds it to the open composer, mentions it in the open chat,
	 * attaches it to your context, a project or a doc ("Attach to…") or puts a reference to it in another doc
	 * ("Reference in…"), each a searchable list beside the menu; then the item's own commands. Each one is shown only when its callback is given, so the host leaves
	 * out what the person may not do or what is not open. The menu closes after any choice. A right-click on the row
	 * opens the same menu at the pointer (`point`); it then stands in for the browser's own, so it offers
	 * "Open in new tab" for the row's `href`.
	 *
	 * The commands keep one order for every kind, the order other item menus follow too: open, context, then
	 * Select · Pin · Copy · Copy link · Rename · Duplicate, then Pause · Archive (or Close) · Delete… last, in red.
	 */
	import { portal } from "../anchor.ts";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import { floating } from "../controls/floating.ts";
	import type { MenuPoint } from "../controls/context-menu.ts";

	interface Props {
		/** The ⋯ button it hangs from. */
		anchor: HTMLElement | null;
		/** A right-click's pointer: the menu opens there (`contextMenuAt`). */
		point?: MenuPoint | null;
		kind: NavItemKind;
		title: string;
		icon: IconName;
		/** The document it is kept in, by name, when it is not the workspace's own. */
		place?: string;
		/** When it last changed: "2h ago". */
		edited?: string;
		/** How many things it references (a doc), or how many docs place it. */
		references?: number;
		/** A line of its words under the head: a doc's opening, a project's open question. */
		summary?: string;
		/** What else the head tells about it, one line each. */
		facts?: NavItemFact[];
		/** Escape, a press outside, or a choice. */
		onclose: () => void;
		/** The item's page: "Open in new tab". */
		href?: string;
		onstartwork?: () => void;
		onnewchat?: () => void;
		onopenbeside?: () => void;
		/** "Add to the open composer": given only while a composer is open to take it. */
		onaddtocomposer?: () => void;
		/** "Mention in this chat": given only while a chat composer is open. */
		onmention?: () => void;
		/** Where "Reference in…" can put it; with none, the entry is left out. */
		targets?: NavItemTarget[];
		onreference?: (target: NavItemTarget) => void;
		/** Where "Attach to…" can attach it: your context, projects and docs, the same action as dropping it on them. */
		attachTargets?: NavItemTarget[];
		onattach?: (target: NavItemTarget) => void;
		/** Pinned to the sidebar now: the entry says "Unpin". Absent `onpin`: no entry. */
		pinned?: boolean;
		onpin?: () => void;
		oncopylink?: () => void;
		/** Copies the thing itself (pasted in a chat or doc it is that thing; elsewhere its link). */
		oncopy?: () => void;
		onrename?: () => void;
		/** In the selection of several rows now: the entry says "Deselect". Absent `onselect`: no entry. */
		selected?: boolean;
		/** Selects the row to act on several at once: on a touch screen, which has no ⌘/Ctrl or Shift. */
		onselect?: () => void;
		/** Docs only. */
		onduplicate?: () => void;
		/** A doc picked whole for the composer, or not. */
		ticked?: boolean;
		ontick?: () => void;
		/** A goal that is not paused yet: "Pause"; a paused one: "Resume". Absent `onpause`: no entry. */
		paused?: boolean;
		onpause?: () => void;
		/** "Archive" (a doc, research), "Restore" (an archived doc), "Close project" (a project), "Close goal" (a goal). */
		archiveLabel?: string;
		onarchive?: () => void;
		ondelete?: () => void;
	}

	let { anchor, point, kind, title, icon, place, edited, references, summary, facts = [], onclose, href, onstartwork, onnewchat, onopenbeside, onaddtocomposer, onmention, targets = [], onreference, attachTargets = [], onattach, pinned = false, onpin, oncopylink, oncopy, onrename, selected = false, onselect, onduplicate, ticked = false, ontick, paused = false, onpause, archiveLabel = "Archive", onarchive, ondelete }: Props = $props();

	let panel = $state<HTMLDivElement>();
	let sub = $state<HTMLDivElement>();
	/** The "Reference in…" row, while its list is open beside the menu. */
	let referring = $state<HTMLElement | null>(null);
	/** What the list beside the menu does with a pick: put a reference in a doc, or attach to a doc or project. */
	let listing = $state<"reference" | "attach">("reference");
	const listed = $derived(listing === "attach" ? attachTargets : targets);
	let query = $state("");

	const meta = $derived([NAV_ITEM_KIND[kind], place, edited && `edited ${edited}`, references !== undefined && `${references} ${references === 1 ? "reference" : "references"}`].filter(Boolean).join(" · "));
	const shown = $derived.by(() => {
		const q = query.trim().toLowerCase();
		const found = q ? listed.filter((target) => target.title.toLowerCase().includes(q)) : listed;
		const groups: { heading: string; items: NavItemTarget[] }[] = [];
		for (const target of found) {
			const group = groups.find((g) => g.heading === target.group);
			if (group) group.items.push(target);
			else groups.push({ heading: target.group, items: [target] });
		}
		return groups;
	});
	const hasContext = $derived(!!(onaddtocomposer || onmention || (onreference && targets.length) || (onattach && attachTargets.length)));
	const hasOwn = $derived(!!(href || onselect || onpin || oncopylink || oncopy || onrename || onduplicate || ontick));

	$effect(() => {
		if (!panel) return;
		queueMicrotask(() => panel?.querySelector<HTMLElement>("[role='menuitem']")?.focus());
	});

	/** Runs a choice once the menu is gone, focus back on its button. */
	function choose(run: (() => void) | undefined) {
		anchor?.focus();
		onclose();
		run?.();
	}

	function dismiss() {
		anchor?.focus();
		onclose();
	}

	/** The list beside the menu is part of it: a press there is not outside. */
	function outside(event: PointerEvent) {
		if (sub?.contains(event.target as Node)) return;
		onclose();
	}

	function toggleRefer(row: HTMLElement, as: "reference" | "attach" = "reference") {
		referring = referring === row ? null : row;
		listing = as;
		query = "";
	}

	/** Up and Down walk the items of the panel the focus is in; Left closes the list beside. */
	function keydown(event: KeyboardEvent) {
		const box = event.currentTarget as HTMLElement;
		if (event.key === "ArrowLeft" && box === sub) {
			event.preventDefault();
			const row = referring;
			referring = null;
			return row?.focus();
		}
		if (event.key === "ArrowRight" && box === panel && (document.activeElement as HTMLElement | null)?.hasAttribute("data-nav-item-refer")) {
			event.preventDefault();
			const row = document.activeElement as HTMLElement;
			return toggleRefer(row, row.hasAttribute("data-nav-item-attach") ? "attach" : "reference");
		}
		if (event.key === "Tab" && box === panel) return onclose();
		const items = [...box.querySelectorAll<HTMLElement>("[role='menuitem']:not([disabled])")];
		const at = items.indexOf(document.activeElement as HTMLElement);
		const next = event.key === "ArrowDown" ? (at + 1) % items.length : event.key === "ArrowUp" ? (at <= 0 ? items.length - 1 : at - 1) : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : -2;
		if (next === -2 || !items.length) return;
		event.preventDefault();
		items[next]?.focus();
	}

	const ROW = "flex min-h-9 w-full items-center gap-2.5 rounded-(--r-2) border-none bg-transparent px-2.5 py-1.5 text-left text-(length:--text-md)/(--lh) text-fg transition-colors duration-150 hover:bg-(--hover) focus-visible:bg-(--hover) focus-visible:-outline-offset-2 max-sm:min-h-11";
	const TILE = "flex min-h-16 flex-col items-center justify-center gap-1 rounded-(--r-2) border border-line bg-(--panel) px-1 py-2 text-(length:--text-sm)/(--lh) text-fg transition-colors duration-150 hover:bg-(--hover) focus-visible:bg-(--hover) focus-visible:-outline-offset-2";
</script>

{#snippet row(label: string, glyph: IconName, run: (() => void) | undefined, hint?: string, command?: string, tone: "default" | "danger" = "default")}
	<button type="button" role="menuitem" class={cx(ROW, tone === "danger" && "text-danger-text")} data-doc-command={command} onclick={() => choose(run)}>
		<Icon name={glyph} size={16} class={cx("flex-none", tone === "danger" ? "text-danger-text" : "text-(--text-2)")} />
		<span class="min-w-0 flex-1 truncate">{label}</span>
		{#if hint}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{hint}</span>{/if}
	</button>
{/snippet}

<div
	bind:this={panel}
	use:portal
	use:floating={{ anchor, point, placement: "bottom-start", onoutside: outside, onescape: () => (referring ? ((referring.focus(), (referring = null))) : dismiss()) }}
	role="menu"
	aria-label={`${NAV_ITEM_KIND[kind]} ${title}`}
	tabindex="-1"
	class="z-[60] flex w-[300px] max-w-[calc(100vw-16px)] flex-col rounded-(--r-3) border border-line bg-(--panel) p-1 text-fg shadow-overlay outline-none"
	data-nav-item-menu={kind}
	onkeydown={keydown}
>
	<div class="flex items-start gap-3 px-2.5 pb-2 pt-2">
		<span class="grid size-9 flex-none place-items-center rounded-(--r-2) border border-line text-(--text-2)" aria-hidden="true"><Icon name={icon} size={16} /></span>
		<div class="min-w-0 flex-1">
			<p class="m-0 truncate text-(length:--text-sm)/(--lh) font-semibold text-fg" title={title}>{title}</p>
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-nav-item-meta>{meta}</p>
		</div>
	</div>
	{#if summary || facts.length}
		<div class="mx-1 mb-1 flex flex-col gap-1.5 rounded-(--r-2) bg-bg-subtle px-2.5 py-2" data-nav-item-details>
			{#if summary}<p class="m-0 line-clamp-3 text-(length:--text-sm)/(--lh) text-fg" data-nav-item-summary>{summary}</p>{/if}
			{#if facts.length}
				<dl class="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-(length:--text-sm)/(--lh)">
					{#each facts as fact (fact.label)}
						<dt class="text-(--text-2)">{fact.label}</dt>
						<dd class="m-0 truncate text-fg" title={fact.value} data-nav-item-fact={fact.label}>{fact.value}</dd>
					{/each}
				</dl>
			{/if}
		</div>
	{/if}
	{#if onstartwork || onnewchat || onopenbeside}
		<div class="grid grid-cols-3 gap-1 px-1 pb-1">
			{#if onstartwork}<button type="button" role="menuitem" class={TILE} data-nav-item-command="start-work" onclick={() => choose(onstartwork)}><Icon name="play" size={16} class="text-(--text-2)" /><span>New project</span></button>{/if}
			{#if onnewchat}<button type="button" role="menuitem" class={TILE} data-nav-item-command="new-chat" onclick={() => choose(onnewchat)}><Icon name="message-square" size={16} class="text-(--text-2)" /><span>New chat</span></button>{/if}
			{#if onopenbeside}<button type="button" role="menuitem" class={TILE} data-nav-item-command="open-beside" onclick={() => choose(onopenbeside)}><Icon name="panel-right" size={16} class="text-(--text-2)" /><span>Open beside</span></button>{/if}
		</div>
	{/if}
	{#if hasContext}
		<p class="m-0 px-2.5 pb-1 pt-2 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">Use it as context</p>
		{#if onaddtocomposer}{@render row("Add to the open composer", "plus", onaddtocomposer, "drag", "add-to-composer")}{/if}
		{#if onmention}{@render row("Mention in this chat", "user", onmention, "@", "mention")}{/if}
		{#if onattach && attachTargets.length}
			<button
				type="button"
				role="menuitem"
				class={cx(ROW, referring && listing === "attach" && "bg-(--press) hover:bg-(--press)")}
				aria-haspopup="menu"
				aria-expanded={!!referring && listing === "attach"}
				data-nav-item-refer
				data-nav-item-attach
				onclick={(event) => toggleRefer(event.currentTarget, "attach")}
			>
				<Icon name="paperclip" size={16} class="flex-none text-(--text-2)" />
				<span class="min-w-0 flex-1 truncate">Attach to…</span>
				<Icon name="chevron-right" size={14} class="flex-none text-(--text-2)" />
			</button>
		{/if}
		{#if onreference && targets.length}
			<button
				type="button"
				role="menuitem"
				class={cx(ROW, referring && listing === "reference" && "bg-(--press) hover:bg-(--press)")}
				aria-haspopup="menu"
				aria-expanded={!!referring && listing === "reference"}
				data-nav-item-refer
				onclick={(event) => toggleRefer(event.currentTarget, "reference")}
			>
				<Icon name="link" size={16} class="flex-none text-(--text-2)" />
				<span class="min-w-0 flex-1 truncate">Reference in…</span>
				<Icon name="chevron-right" size={14} class="flex-none text-(--text-2)" />
			</button>
		{/if}
	{/if}
	{#if hasOwn}
		<div role="separator" class="my-1 h-px flex-none bg-line"></div>
		{#if href}
			<a role="menuitem" class={cx(ROW, "no-underline")} href={href} target="_blank" rel="noopener" data-doc-command="open-new-tab" onclick={() => choose(undefined)}>
				<Icon name="external-link" size={16} class="flex-none text-(--text-2)" />
				<span class="min-w-0 flex-1 truncate">Open in new tab</span>
			</a>
		{/if}
		{#if onselect}{@render row(selected ? "Deselect" : "Select", "check", onselect, undefined, "select")}{/if}
		{#if onpin}{@render row(pinned ? "Unpin" : "Pin to the sidebar", "pin", onpin, undefined, "pin")}{/if}
		{#if oncopy}{@render row("Copy", "copy", oncopy, undefined, "copy")}{/if}
		{#if oncopylink}{@render row("Copy link", "link", oncopylink, undefined, "copy-link")}{/if}
		{#if onrename}{@render row("Rename", "pencil", onrename, undefined, "rename")}{/if}
		{#if onduplicate}{@render row("Duplicate", "file", onduplicate, undefined, "duplicate")}{/if}
		{#if ontick}{@render row(ticked ? "Untick the whole doc" : "Tick the whole doc", "check", ontick, undefined, "tick")}{/if}
	{/if}
	{#if onpause || onarchive || ondelete}
		<div role="separator" class="my-1 h-px flex-none bg-line"></div>
		{#if onpause}{@render row(paused ? "Resume" : "Pause", paused ? "play" : "pause", onpause, undefined, "pause")}{/if}
		{#if onarchive}{@render row(archiveLabel, "archive", onarchive, undefined, "archive")}{/if}
		{#if ondelete}{@render row("Delete…", "trash", ondelete, undefined, "delete", "danger")}{/if}
	{/if}
</div>

{#if referring}
	<div
		bind:this={sub}
		use:portal
		use:floating={{ anchor: referring, placement: "right-start", onoutside: (event) => !panel?.contains(event.target as Node) && onclose() }}
		role="menu"
		aria-label={listing === "attach" ? `Attach ${title} to` : `Reference ${title} in`}
		tabindex="-1"
		class="z-[61] flex max-h-[min(420px,calc(100dvh-16px))] w-[270px] max-w-[calc(100vw-16px)] flex-col rounded-(--r-3) border border-line bg-(--panel) p-1 text-fg shadow-overlay outline-none"
		data-nav-item-targets
		onkeydown={keydown}
	>
		<label class="m-1 flex h-9 flex-none items-center gap-2 rounded-(--r-2) border border-line-strong bg-(--panel) px-2.5">
			<Icon name="search" size={14} class="flex-none text-(--text-2)" />
			<!-- svelte-ignore a11y_autofocus -->
			<input
				type="search"
				class="min-w-0 flex-1 border-none bg-transparent text-(length:--text-sm)/(--lh) text-fg outline-none! placeholder:text-(--text-2)"
				placeholder={listing === "attach" ? "Find a project or doc" : "Find a doc"}
				aria-label={listing === "attach" ? "Find a project or doc" : "Find a doc"}
				autofocus
				value={query}
				oninput={(event) => (query = event.currentTarget.value)}
				onkeydown={(event) => event.key === "ArrowDown" && (event.preventDefault(), sub?.querySelector<HTMLElement>("[role='menuitem']")?.focus())}
				data-nav-item-find
			/>
		</label>
		<div class="min-h-0 flex-1 overflow-y-auto">
			{#each shown as group (group.heading)}
				{#if group.heading}<p class="m-0 px-2.5 pb-1 pt-2 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">{group.heading}</p>{/if}
				{#each group.items as target (target.id)}
					<button type="button" role="menuitem" class={ROW} data-nav-item-target={target.id} data-attach-target={listing === "attach" ? target.id : undefined} onclick={() => {
						// Read before the menu closes: a host that drops the menu's props on close would lose it.
						const act = listing === "attach" ? onattach : onreference;
						choose(() => act?.(target));
					}}>
						<Icon name={target.icon} size={16} class="flex-none text-(--text-2)" />
						<span class="min-w-0 flex-1 truncate">{target.title}</span>
						{#if target.detail ?? target.kind !== "doc"}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{target.detail ?? target.kind}</span>{/if}
					</button>
				{/each}
			{:else}
				<p class="m-0 px-2.5 py-3 text-(length:--text-sm)/(--lh) text-(--text-2)">Nothing matches.</p>
			{/each}
		</div>
	</div>
{/if}
