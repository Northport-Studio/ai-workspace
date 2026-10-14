<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** What the composer does with a message: answer it in the chat, start work, write a spec, make a prototype, or refine one. */
	export type DocComposerMode = "ask" | "work" | "spec" | "prototype" | "refine";

	export const MODE_LABEL: Record<DocComposerMode, string> = { ask: "Ask", work: "Work", spec: "Spec", prototype: "Prototype", refine: "Refine" };
	const MODE_ICON: Record<DocComposerMode, IconName> = { ask: "chat", work: "play", spec: "file-text", prototype: "grid", refine: "refresh" };

	/** One thing the message reads: the doc, a section of it, a file placed in it, anything ticked. */
	export interface DocComposerContextItem {
		id: string;
		icon: IconName;
		thumb?: string;
		title: string;
		/** "this doc · 6 sections", "placed in it", "whole doc", "Files". */
		note: string;
	}

	/** A file attached to the message: it is uploaded into Uploads as it is added. */
	export interface DocComposerAttachment {
		id: string;
		name: string;
		/** The kind in a word, on the tile: "PNG", "M4A". */
		kind: string;
		thumb?: string;
		/** "PNG · 1.4 MB", "Uploading 64%", "Too large: 212 MB, 50 MB max", "Upload stopped". */
		detail: string;
		state: "uploading" | "ready" | "failed" | "too-large";
		progress?: number;
	}

	/** A row of the @ search: a doc (whole) or a file of the board, by kind. */
	export interface DocComposerSearchItem {
		id: string;
		icon: IconName;
		title: string;
		/** At the right: "Files", "Research", "Docs · whole doc". */
		group: string;
		checked: boolean;
	}

	export interface DocComposerPrefs {
		kind?: string;
		directions?: number;
		look?: string;
		also: string[];
	}

	export const PREF_KINDS = [
		["web", "Web app"],
		["mobile", "Mobile"],
		["tablet", "Tablet"],
		["dashboard", "Dashboard"],
		["desktop", "Desktop app"],
		["landing", "Landing page"],
		["email", "Email"],
		["slides", "Slides"],
	] as const;
	export const PREF_DIRECTIONS = [
		[1, "One"],
		[2, "Two"],
		[3, "Three"],
	] as const;
	export const PREF_LOOKS = [
		["wireframe", "Wireframe"],
		["product", "Product styles"],
		["polished", "Polished"],
	] as const;
	export const PREF_ALSO = [
		["empty", "Empty states"],
		["errors", "Errors"],
		["loading", "Loading"],
		["dialogs", "Dialogs"],
	] as const;

	export type DocComposerAttachKind = "computer" | "board" | "link" | "screenshot" | "repo";
</script>

<script lang="ts">
	import { type Snippet, tick } from "svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Spinner from "../Spinner.svelte";
	import type { QueuedMessage } from "./Composer.svelte";
	import ComposerSuggest from "./ComposerSuggest.svelte";
	import QueuedMessages from "./QueuedMessages.svelte";
	import UsageMeter, { type UsageTotals, type UsageWindow } from "./UsageMeter.svelte";
	import { applySuggestion, suggestionsFor, type ComposerCommand, type ComposerSuggestion } from "./composer-assist.ts";

	interface Props {
		text: string;
		ontext: (value: string) => void;
		placeholder: string;
		/** What the chip says: "Launch and its 4 references", "Nothing picked: only your message". */
		chip: string;
		context: DocComposerContextItem[];
		contextOpen: boolean;
		oncontextopen: (open: boolean) => void;
		onremovecontext?: (id: string) => void;
		/** Under the list: what is not read. */
		notRead: string;
		attachments: DocComposerAttachment[];
		onremoveattachment: (id: string) => void;
		onretry?: (id: string) => void;
		/** A recording is among the attachments: "The recording is transcribed". */
		transcribed?: boolean;
		attachOpen: boolean;
		onattachopen: (open: boolean) => void;
		onattach: (kind: DocComposerAttachKind) => void;
		/** The @ search over docs and files. */
		search: { open: boolean; query: string; items: DocComposerSearchItem[]; active: number } | null;
		onsearch: (open: boolean) => void;
		onsearchquery: (value: string) => void;
		onsearchpick: (id: string) => void;
		onsearchmove?: (by: number) => void;
		modes: DocComposerMode[];
		mode: DocComposerMode;
		onmode: (mode: DocComposerMode) => void;
		/** Prototype mode: "For this run". */
		specify?: { open: boolean; prefs: DocComposerPrefs; summary: string } | null;
		onspecify?: (open: boolean) => void;
		onprefs?: (prefs: DocComposerPrefs) => void;
		/** Refine on a prototype's page: "Round 24 · 6 comments". */
		roundChip?: string;
		canSend: boolean;
		/** A turn started from here runs: Send is Stop, and the line under says where it answers. */
		sending?: { line: string } | null;
		onsend: () => void;
		onstop?: () => void;
		/** Offline: the message is kept as a draft and sent when the connection is back. */
		offline?: boolean;
		/** A draft waits to be sent. */
		queued?: boolean;
		expanded?: boolean;
		onexpand?: () => void;
		/** Dictation is listening. */
		dictating?: boolean;
		ondictate?: () => void;
		/** Files dropped or pasted on the composer. */
		onfiles: (files: File[]) => void;
		/** A phone: a bottom sheet, the modes on a row of their own. */
		phone?: boolean;
		/** Read-only board: nothing can be sent. */
		disabled?: boolean;
		/** Text of the agent and model pill (`Claude Opus, High`); left out, there is none. It opens the picker, anchored to it. */
		modelLabel?: string;
		onpickmodel?: (anchor: HTMLElement) => void;
		/** The chat's messages waiting for its agent's turn to end, as the main chat's composer lists them. */
		waiting?: QueuedMessage[];
		onremovequeued?: (id: string) => void;
		onclearqueued?: () => void;
		onsteerqueued?: (id: string) => void;
		oneditqueued?: (id: string) => void;
		/** A queued message is in the box being edited: Send saves it, Escape or Cancel leaves it as it was. */
		editing?: boolean;
		oncanceledit?: () => void;
		/** While an answer is on its way (`sending`): Steer pushes what is written into the running turn. Queue (`onsend`) waits for it. */
		onsteer?: () => void;
		/** Offered when the text starts with `/`. */
		commands?: ComposerCommand[];
		/** What the conversation used and the plan limits, as a ring before Send. */
		usage?: { totals: UsageTotals | null; windows?: UsageWindow[]; observedAt?: string | null; now: number; open: boolean; ontoggle: (open: boolean) => void };
	}

	let {
		text,
		ontext,
		placeholder,
		chip,
		context,
		contextOpen,
		oncontextopen,
		onremovecontext,
		notRead,
		attachments,
		onremoveattachment,
		onretry,
		transcribed = false,
		attachOpen,
		onattachopen,
		onattach,
		search,
		onsearch,
		onsearchquery,
		onsearchpick,
		onsearchmove,
		modes,
		mode,
		onmode,
		specify = null,
		onspecify,
		onprefs,
		roundChip,
		canSend,
		sending = null,
		onsend,
		onstop,
		offline = false,
		queued = false,
		expanded = false,
		onexpand,
		dictating = false,
		ondictate,
		onfiles,
		phone = false,
		disabled = false,
		modelLabel,
		onpickmodel,
		waiting = [],
		onremovequeued,
		onclearqueued,
		onsteerqueued,
		oneditqueued,
		editing = false,
		oncanceledit,
		onsteer,
		commands = [],
		usage,
	}: Props = $props();

	let focused = $state(false);
	let root = $state<HTMLDivElement>();
	// A press anywhere else lets it fold back to one line (when nothing is written in it).
	$effect(() => {
		const away = (event: PointerEvent) => {
			if (root && !root.contains(event.target as Node)) focused = false;
		};
		document.addEventListener("pointerdown", away, true);
		return () => document.removeEventListener("pointerdown", away, true);
	});
	/** A phone's mode list, opened from its one-row composer. */
	let modeList = $state(false);
	let over = $state(false);
	let field = $state<HTMLTextAreaElement>();
	/** Collapsed to one line while nothing is in it and it is not being written in. */
	const open = $derived(focused || !!text || attachments.length > 0 || contextOpen || attachOpen || !!search?.open || !!specify?.open || expanded || !!sending || offline || waiting.length > 0 || editing);

	// ── /commands ────────────────────────────────────────────────────────
	const uid = $props.id();
	const listId = `doc-composer-suggest-${uid}`;
	let caret = $state(0);
	let active = $state(0);
	/** Escape closed the list; typing opens it again. */
	let dismissed = $state(false);
	const items = $derived(dismissed || disabled ? [] : suggestionsFor(text, caret, commands, []));
	$effect(() => {
		void items.length;
		active = 0;
	});

	async function pickSuggestion(item: ComposerSuggestion) {
		const next = applySuggestion(text, caret, item);
		ontext(next.value);
		next.run?.();
		await tick();
		field?.focus();
		field?.setSelectionRange(next.caret, next.caret);
		caret = next.caret;
	}

	function key(event: KeyboardEvent) {
		if (items.length > 0 && !event.isComposing) {
			if (event.key === "ArrowDown" || event.key === "ArrowUp") {
				event.preventDefault();
				active = (active + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
				return;
			}
			if (event.key === "Enter" || event.key === "Tab") {
				event.preventDefault();
				void pickSuggestion(items[active]!);
				return;
			}
			if (event.key === "Escape") {
				event.preventDefault();
				event.stopPropagation();
				dismissed = true;
				return;
			}
		}
		if (event.key === "Escape" && editing && oncanceledit) {
			event.preventDefault();
			event.stopPropagation();
			oncanceledit();
			return;
		}
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			// While an answer is on its way, it is queued (or Save, editing a queued message).
			if (canSend) onsend();
		} else if (event.key === "@" && !event.metaKey && !event.ctrlKey) {
			// "@" at a word's start opens the search instead of being typed.
			const at = field?.selectionStart ?? text.length;
			if (at === 0 || /\s/.test(text[at - 1] ?? " ")) {
				event.preventDefault();
				onsearch(true);
			}
		}
	}
	function searchKey(event: KeyboardEvent) {
		if (!search) return;
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			onsearchmove?.(event.key === "ArrowDown" ? 1 : -1);
		} else if (event.key === "Enter") {
			event.preventDefault();
			const item = search.items[search.active];
			if (item) onsearchpick(item.id);
		} else if (event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			onsearch(false);
			field?.focus();
		}
	}
	function drop(event: DragEvent) {
		over = false;
		const files = [...(event.dataTransfer?.files ?? [])];
		if (!files.length) return;
		event.preventDefault();
		event.stopPropagation();
		onfiles(files);
	}
	function paste(event: ClipboardEvent) {
		const files = [...(event.clipboardData?.files ?? [])];
		if (!files.length) return;
		event.preventDefault();
		onfiles(files);
	}
	const toggle = <T,>(list: readonly T[], value: T): T[] => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
	const pill = (on: boolean) => ["inline-flex h-8 items-center rounded-control border px-2.5 text-small", on ? "border-accent-text bg-accent-subtle font-medium text-accent-text" : "border-line bg-bg text-fg hover:bg-surface-hover"];
	const tool = "inline-flex h-8 flex-none items-center gap-1.5 rounded-control border-none bg-transparent px-2 text-small text-fg-muted hover:bg-surface-hover hover:text-fg";
</script>

{#snippet contextChip(compact: boolean)}
	<button type="button" class={["inline-flex h-8 min-w-0 items-center gap-1.5 rounded-control border border-line bg-surface px-2.5 text-small text-fg hover:bg-surface-hover", compact ? "max-w-[150px]" : "max-w-full"]} aria-expanded={contextOpen} data-composer-context onclick={() => oncontextopen(!contextOpen)}>
		<Icon name="layers" size={14} class="flex-none text-fg-muted" />
		<span class="min-w-0 truncate">{chip}</span>
		<Icon name={contextOpen ? "chevron-up" : "chevron-down"} size={12} class="flex-none text-fg-muted" />
	</button>
{/snippet}

{#snippet modeSwitch()}
	<div role="radiogroup" aria-label="What to do" class="flex flex-none items-center gap-0.5 rounded-control border border-line bg-bg p-0.5" data-composer-modes>
		{#each modes as m (m)}
			<button type="button" role="radio" aria-checked={mode === m} class={["inline-flex h-7 items-center gap-1.5 rounded-control border-none px-2 text-small", mode === m ? "bg-surface-active font-medium text-fg" : "bg-transparent text-fg-muted hover:bg-surface-hover"]} data-composer-mode={m} onclick={() => onmode(m)}>
				<Icon name={MODE_ICON[m]} size={13} />{MODE_LABEL[m]}
			</button>
		{/each}
	</div>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	bind:this={root}
	class={["relative flex flex-col gap-2 rounded-panel border bg-surface p-2.5 shadow-overlay", over ? "border-accent" : "border-line-strong", phone && "rounded-b-none"]}
	data-doc-composer={open ? "open" : "closed"}
	onfocusin={() => (focused = true)}
	onfocusout={(event) => {
		// Focus moving to another of its own controls (a mode, Attach) keeps it open.
		const to = event.relatedTarget as Node | null;
		if (!to || !(event.currentTarget as HTMLElement).contains(to)) focused = false;
	}}
	onpointerdown={() => (focused = true)}
	data-composer-mode-now={mode}
	ondragover={(event) => {
		if (![...(event.dataTransfer?.types ?? [])].includes("Files")) return;
		event.preventDefault();
		over = true;
	}}
	ondragleave={() => (over = false)}
	ondrop={drop}
>
	{#if offline}
		<p class="m-0 flex items-center gap-2 rounded-control bg-warn-bg px-2.5 py-1.5 text-small text-warn-text" role="status" data-composer-offline><Icon name="info" size={14} />Offline: kept as a draft, sent when you're back</p>
	{:else if queued}
		<p class="m-0 flex items-center gap-2 rounded-control bg-surface-hover px-2.5 py-1.5 text-small text-fg-muted" role="status"><Spinner size={12} />Back online: sending the draft…</p>
	{/if}

	{#if waiting.length > 0}<div data-composer-queued><QueuedMessages queued={waiting} {onremovequeued} {onclearqueued} {onsteerqueued} {oneditqueued} /></div>{/if}
	{#if editing}
		<div class="flex items-center gap-1.5 px-1 text-small text-fg-muted" data-composer-editing>
			<Icon name="pencil" size={14} class="flex-none" /><span class="min-w-0 truncate">Editing queued message</span><span aria-hidden="true">·</span>
			{#if oncanceledit}<button type="button" onclick={oncanceledit} class="min-h-6 flex-none rounded-control border-none bg-transparent px-1 text-small font-medium text-fg-muted underline-offset-2 hover:text-fg hover:underline">Cancel</button>{/if}
		</div>
	{/if}

	{#if open}
		<div class="flex items-center gap-2">
			<span class="flex min-w-0 flex-1 items-center gap-2">
				{@render contextChip(false)}
				{#if roundChip}<span class="inline-flex h-8 flex-none items-center gap-1.5 rounded-control border border-line bg-bg px-2.5 text-small text-fg" data-composer-round><Icon name="grid" size={13} class="text-fg-muted" />{roundChip}</span>{/if}
			</span>
			<button type="button" class="inline-flex h-8 flex-none items-center gap-1 rounded-control border border-accent-text bg-accent-subtle px-2.5 text-small font-medium text-accent-text hover:brightness-95" data-composer-add onclick={() => onsearch(true)}><Icon name="plus" size={13} />Add <span class="text-small opacity-70">@</span></button>
			{#if onexpand}<IconButton label={expanded ? "Shrink" : "Expand"} size={28} onclick={onexpand}><Icon name={expanded ? "minimize" : "expand"} size={14} /></IconButton>{/if}
		</div>
	{/if}

	{#if contextOpen}
		<div class="flex flex-col rounded-control border border-line bg-bg" data-composer-context-list>
			{#each context as item (item.id)}
				<div class="flex min-h-8 items-center gap-2 border-b border-line px-2.5 text-small last:border-b-0" data-context-item={item.id}>
					{#if item.thumb}<img src={item.thumb} alt="" class="size-5 flex-none rounded-control border border-line object-cover" />{:else}<Icon name={item.icon} size={14} class="flex-none text-fg-muted" />{/if}
					<span class="min-w-0 flex-1 truncate text-fg">{item.title}</span>
					<span class="flex-none text-fg-muted">{item.note}</span>
					{#if onremovecontext}<IconButton label={`Leave ${item.title} out`} size={24} onclick={() => onremovecontext(item.id)}><Icon name="close" size={12} /></IconButton>{/if}
				</div>
			{:else}
				<p class="m-0 px-2.5 py-2 text-small text-fg-muted">Nothing picked: only your message.</p>
			{/each}
			<p class="m-0 flex items-start gap-1.5 border-t border-line px-2.5 py-1.5 text-small text-fg-muted" data-composer-not-read><Icon name="info" size={12} class="mt-0.5 flex-none" />{notRead}</p>
		</div>
	{/if}

	{#if search?.open}
		<div class="absolute bottom-full left-0 right-0 z-10 mb-2 flex max-h-[min(360px,60vh)] flex-col overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay" data-composer-search>
			<label class="m-2 flex h-9 flex-none items-center gap-2 rounded-control border border-line-strong bg-bg px-3">
				<Icon name="search" size={14} class="text-fg-muted" />
				<!-- svelte-ignore a11y_autofocus -->
				<input class="min-w-0 flex-1 border-none bg-transparent text-body text-fg outline-none" placeholder="Find a doc or a file" aria-label="Find a doc or a file" value={search.query} autofocus oninput={(event) => onsearchquery((event.currentTarget as HTMLInputElement).value)} onkeydown={searchKey} />
			</label>
			<div class="min-h-0 flex-1 overflow-y-auto px-2" role="listbox" aria-label="Docs and files">
				{#each search.items as item, i (item.id)}
					<button type="button" role="option" aria-selected={i === search.active} class={["flex h-9 w-full items-center gap-2.5 rounded-control border-none px-2 text-left text-small", i === search.active ? "bg-surface-active" : "bg-transparent hover:bg-surface-hover"]} data-search-item={item.id} onclick={() => onsearchpick(item.id)}>
						<span class={["grid size-[18px] flex-none place-items-center rounded-control border", item.checked ? "border-accent bg-accent text-accent-contrast" : "border-line-strong bg-bg"]}>{#if item.checked}<Icon name="check" size={12} />{/if}</span>
						<Icon name={item.icon} size={14} class="flex-none text-fg-muted" />
						<span class="min-w-0 flex-1 truncate text-fg">{item.title}</span>
						<span class="flex-none text-fg-muted">{item.group}</span>
					</button>
				{:else}
					<p class="m-0 px-2 py-3 text-small text-fg-muted">Nothing on this board matches.</p>
				{/each}
			</div>
			<p class="m-0 flex flex-none items-center gap-2 border-t border-line px-3 py-2 text-small text-fg-muted" data-composer-search-foot><span class="rounded-control border border-line px-1">↵</span> add<span class="flex-1"></span>Or tick it in the side, or drop a file here</p>
		</div>
	{/if}

	{#if attachments.length}
		<div class={["grid gap-2", phone ? "grid-cols-1" : "grid-cols-3"]} data-composer-attachments>
			{#each attachments as item (item.id)}
				{@const bad = item.state === "failed" || item.state === "too-large"}
				<div class={["relative flex h-14 min-w-0 items-center gap-2.5 overflow-hidden rounded-control border px-2", bad ? "border-danger bg-danger-bg" : "border-line bg-bg"]} data-attachment={item.id} data-attachment-state={item.state}>
					{#if item.thumb}<img src={item.thumb} alt="" class="size-10 flex-none rounded-control border border-line object-cover" />{:else}<span class={["grid size-10 flex-none place-items-center rounded-control text-small font-bold", bad ? "bg-danger-bg text-danger-text" : "bg-surface-hover text-fg-muted"]}>{item.kind.slice(0, 4)}</span>{/if}
					<span class="flex min-w-0 flex-1 flex-col">
						<span class="truncate text-small font-medium text-fg">{item.name}</span>
						<span class={["truncate text-small", bad ? "text-danger-text" : "text-fg-muted"]}>{item.detail}</span>
					</span>
					{#if item.state === "failed" && onretry}<button type="button" class="flex-none rounded-control border-none bg-transparent px-1.5 text-small font-medium text-fg hover:bg-surface-hover" data-attachment-retry onclick={() => onretry(item.id)}>Retry</button>{/if}
					<IconButton label={`Remove ${item.name}`} size={24} onclick={() => onremoveattachment(item.id)}><Icon name="close" size={12} /></IconButton>
					{#if item.state === "uploading"}<span class="absolute inset-x-0 bottom-0 h-[3px] bg-line"><span class="block h-full bg-accent-text" style="width:{Math.round((item.progress ?? 0) * 100)}%"></span></span>{/if}
				</div>
			{/each}
		</div>
		<p class="m-0 flex items-center gap-1.5 text-small text-fg-muted" data-composer-uploads-note>
			<Icon name="download" size={12} />
			{#if attachments.some((a) => a.state === "failed" || a.state === "too-large")}The message can still be sent; failed files stay out.{:else}Kept in Uploads, so the doc and later questions can use them{/if}
			<span class="flex-1"></span>{#if transcribed}<span data-composer-transcribed>The recording is transcribed</span>{/if}
		</p>
	{/if}

	<div class={["relative flex", open ? "flex-col" : "items-center gap-2"]}>
		{#if items.length > 0}<ComposerSuggest {items} {active} id={listId} onpick={(item) => void pickSuggestion(item)} onhover={(i) => (active = i)} />{/if}
		<textarea
			bind:this={field}
			class={["w-full resize-none border-none bg-transparent px-1 text-body leading-6 text-fg outline-none placeholder:text-fg-muted", open ? (expanded ? "min-h-[240px]" : "min-h-[52px]") : "h-6"]}
			rows={open ? (expanded ? 10 : 2) : 1}
			value={text}
			{placeholder}
			aria-label="Message"
			disabled={disabled}
			data-composer-text
			aria-autocomplete={commands.length ? "list" : undefined}
			aria-controls={items.length > 0 ? listId : undefined}
			aria-activedescendant={items.length > 0 ? `${listId}-${active}` : undefined}
			oninput={(event) => {
				dismissed = false;
				caret = event.currentTarget.selectionStart;
				ontext(event.currentTarget.value);
			}}
			onkeyup={(event) => !["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(event.key) && (caret = event.currentTarget.selectionStart)}
			onclick={(event) => (caret = event.currentTarget.selectionStart)}
			onblur={() => (dismissed = true)}
			onfocus={(event) => {
				dismissed = false;
				caret = event.currentTarget.selectionStart;
			}}
			onkeydown={key}
			onpaste={paste}
		></textarea>
		{#if !open && onexpand && !phone}<IconButton label="Expand" size={28} onclick={onexpand}><Icon name="expand" size={14} /></IconButton>{/if}
	</div>

	{#if specify?.open && mode === "prototype"}
		<div class="flex flex-col gap-2 rounded-control border border-line bg-bg p-2.5" data-composer-specify>
			<div class="flex items-center gap-2 text-small">
				<span class="font-semibold text-fg">For this run</span>
				<span class="min-w-0 flex-1 truncate text-fg-muted">{specify.prefs.kind || specify.prefs.directions || specify.prefs.look || specify.prefs.also.length ? "Set for this run only" : "Nothing set: decided from context"}</span>
				<button type="button" class="flex-none rounded-control border-none bg-transparent px-1.5 text-small font-medium text-fg hover:bg-surface-hover" data-specify-reset onclick={() => onprefs?.({ also: [] })}>Reset</button>
			</div>
			{#snippet row(label: string, children: Snippet)}
				<div class="flex items-start gap-2">
					<span class="w-[86px] flex-none pt-1.5 text-small text-fg-muted">{label}</span>
					<div class="flex min-w-0 flex-1 flex-wrap gap-1.5">{@render children()}</div>
				</div>
			{/snippet}
			{#snippet kinds()}{#each PREF_KINDS as [id, label] (id)}<button type="button" class={pill(specify!.prefs.kind === id)} aria-pressed={specify!.prefs.kind === id} data-pref-kind={id} onclick={() => onprefs?.({ ...specify!.prefs, kind: specify!.prefs.kind === id ? undefined : id })}>{label}</button>{/each}{/snippet}
			{#snippet directions()}{#each PREF_DIRECTIONS as [n, label] (n)}<button type="button" class={pill(specify!.prefs.directions === n)} aria-pressed={specify!.prefs.directions === n} data-pref-directions={n} onclick={() => onprefs?.({ ...specify!.prefs, directions: specify!.prefs.directions === n ? undefined : n })}>{label}</button>{/each}{/snippet}
			{#snippet looks()}{#each PREF_LOOKS as [id, label] (id)}<button type="button" class={pill(specify!.prefs.look === id)} aria-pressed={specify!.prefs.look === id} data-pref-look={id} onclick={() => onprefs?.({ ...specify!.prefs, look: specify!.prefs.look === id ? undefined : id })}>{label}</button>{/each}{/snippet}
			{#snippet also()}{#each PREF_ALSO as [id, label] (id)}<button type="button" class={pill(specify!.prefs.also.includes(id))} aria-pressed={specify!.prefs.also.includes(id)} data-pref-also={id} onclick={() => onprefs?.({ ...specify!.prefs, also: toggle(specify!.prefs.also, id) })}>{label}</button>{/each}{/snippet}
			{@render row("Kind", kinds)}
			{@render row("Directions", directions)}
			{@render row("Look", looks)}
			{@render row("Also show", also)}
			<p class="m-0 flex items-start gap-1.5 border-t border-line pt-2 text-small text-fg-muted" data-specify-summary><Icon name="info" size={12} class="mt-0.5 flex-none" />{specify.summary}</p>
		</div>
	{/if}

	{#if attachOpen}
		<div class="flex flex-col gap-1.5 rounded-control bg-surface-hover p-2" data-composer-attach-menu>
			<div class="flex flex-wrap gap-1.5">
				{#each [["computer", "Your computer", "upload"], ["board", "This board", "folder"], ["link", "A link", "link"], ["screenshot", "Screenshot", "monitor"], ["repo", "Repository", "repo"]] as [id, label, icon] (id)}
					<button type="button" class="inline-flex h-8 items-center gap-1.5 rounded-control border border-line bg-bg px-2.5 text-small text-fg hover:bg-surface" data-attach-from={id} onclick={() => onattach(id as DocComposerAttachKind)}><Icon name={icon as IconName} size={14} class="text-fg-muted" />{label}</button>
				{/each}
			</div>
			<span class="px-0.5 text-small text-fg-muted">up to 50 MB each</span>
		</div>
	{/if}

	{#if phone && !open}
		<div class="flex items-center gap-1" data-composer-row>
			<IconButton label="Attach" size={36} onclick={() => onattachopen(true)}><Icon name="paperclip" size={16} /></IconButton>
			<IconButton label="Add from the board (@)" size={36} onclick={() => onsearch(true)}><span class="text-small">@</span></IconButton>
			<span class="min-w-0 flex-1">{@render contextChip(true)}</span>
			<span class="relative flex-none">
				<button type="button" class="inline-flex h-9 items-center gap-1 rounded-control border border-line bg-bg px-2.5 text-small text-fg" aria-haspopup="listbox" aria-expanded={modeList} data-composer-mode-menu onclick={() => (modeList = !modeList)}><Icon name={MODE_ICON[mode]} size={13} />{MODE_LABEL[mode]}<Icon name="chevron-down" size={12} /></button>
				{#if modeList}
					<div role="listbox" aria-label="What to do" class="absolute bottom-full right-0 z-10 mb-1 flex w-[160px] flex-col rounded-panel border border-line-strong bg-surface p-1 shadow-overlay">
						{#each modes as m (m)}
							<button type="button" role="option" aria-selected={mode === m} class={["flex h-11 items-center gap-2 rounded-control border-none px-2 text-left text-body", mode === m ? "bg-surface-active" : "bg-transparent"]} data-composer-mode={m} onclick={() => ((modeList = false), onmode(m))}><Icon name={MODE_ICON[m]} size={14} />{MODE_LABEL[m]}</button>
						{/each}
					</div>
				{/if}
			</span>
			<IconButton label="Send (⌘↵)" size={36} disabled={!canSend} onclick={onsend}><Icon name="send" size={16} /></IconButton>
		</div>
	{:else}
	<!-- Wraps where the column is narrow (a board's Files panel open beside it). -->
	<div class={["flex flex-wrap items-center gap-x-1 gap-y-1.5", open && "border-t border-line pt-2"]}>
		<button type="button" class={[tool, attachOpen && "bg-surface-active text-fg"]} aria-expanded={attachOpen} data-composer-attach onclick={() => onattachopen(!attachOpen)}><Icon name="paperclip" size={14} />Attach<Icon name={attachOpen ? "chevron-up" : "chevron-down"} size={12} /></button>
		<IconButton label="Add from the board (@)" size={32} onclick={() => onsearch(true)}><span class="text-small">@</span></IconButton>
		{#if ondictate}<IconButton label={dictating ? "Stop dictating" : "Dictate"} size={32} active={dictating} onclick={ondictate}><Icon name="mic" size={14} /></IconButton>{/if}
		{#if modelLabel !== undefined && onpickmodel}
			<button type="button" {disabled} aria-haspopup="dialog" title="Choose the agent and model" class="h-8 min-w-0 max-w-[180px] flex-none truncate rounded-control border border-line bg-transparent px-2.5 text-small text-fg-muted hover:bg-surface-hover hover:text-fg" data-composer-model onclick={(event) => onpickmodel(event.currentTarget)}>{modelLabel}</button>
		{/if}
		<span class="mx-1 h-5 w-px flex-none bg-line" aria-hidden="true"></span>
		{#if !open && !phone}{@render contextChip(true)}{/if}
		{#if !phone}{@render modeSwitch()}{/if}
		<span class="min-w-0 flex-1"></span>
		{#if mode === "prototype" && onspecify && open}
			<button type="button" class={["inline-flex h-8 flex-none items-center gap-1.5 rounded-control border px-2.5 text-small", specify?.open ? "border-line-strong bg-surface-active text-fg" : "border-line bg-bg text-fg hover:bg-surface-hover"]} aria-expanded={!!specify?.open} data-composer-specify-toggle onclick={() => onspecify(!specify?.open)}><Icon name="sliders" size={14} />Specify<Icon name={specify?.open ? "chevron-up" : "chevron-down"} size={12} /></button>
		{/if}
		{#if usage}<UsageMeter totals={usage.totals} windows={usage.windows} observedAt={usage.observedAt} now={usage.now} open={usage.open} ontoggle={usage.ontoggle} placement="top-end" />{/if}
		{#if sending}
			{#if editing}
				<button type="button" class="inline-flex h-8 flex-none items-center gap-1.5 rounded-control border border-line-strong bg-bg px-3 text-small font-medium text-fg hover:bg-surface-hover disabled:opacity-60" disabled={!canSend} title="Save the queued message; it keeps its place" data-composer-save onclick={onsend}>Save</button>
			{:else if canSend}
				{#if onsteer}<button type="button" class="inline-flex h-8 flex-none items-center gap-1.5 rounded-control border border-line-strong bg-bg px-3 text-small font-medium text-fg hover:bg-surface-hover" title="Push into the running turn: the agent reads it at its next step" data-composer-steer onclick={onsteer}><Icon name="steer" size={14} />Steer</button>{/if}
				<button type="button" class="inline-flex h-8 flex-none items-center gap-1.5 rounded-control border border-line-strong bg-bg px-3 text-small font-medium text-fg hover:bg-surface-hover" title="Queue this message to send when the turn ends (⌘↵)" data-composer-send data-composer-queue onclick={onsend}><Icon name="send" size={14} />Queue</button>
			{/if}
			<button type="button" class="inline-flex h-8 flex-none items-center gap-1.5 rounded-control border border-line-strong bg-bg px-3 text-small font-medium text-fg hover:bg-surface-hover" data-composer-stop onclick={onstop}><span class="size-3 rounded-control border-2 border-current"></span>Stop</button>
		{:else if open}
			<button type="button" class={["inline-flex h-8 flex-none items-center gap-1.5 rounded-control border-none px-3 text-small font-semibold", canSend ? "bg-accent text-accent-contrast hover:brightness-95" : "cursor-not-allowed bg-surface-hover text-fg-muted"]} disabled={!canSend} aria-keyshortcuts="Meta+Enter" data-composer-send onclick={onsend}><Icon name="send" size={14} />{editing ? "Save" : "Send"} <span class="text-small opacity-70">⌘↵</span></button>
		{:else}
			<IconButton label="Send (⌘↵)" size={32} disabled={!canSend} onclick={onsend}><Icon name="send" size={14} /></IconButton>
		{/if}
	</div>
	{#if phone}<div class="flex items-center gap-2 overflow-x-auto">{@render modeSwitch()}</div>{/if}
	{/if}
	{#if sending}<p class="m-0 flex items-center gap-1.5 px-1 text-small text-fg-muted" role="status" data-composer-sending><Spinner size={10} />{sending.line}</p>{/if}
</div>
