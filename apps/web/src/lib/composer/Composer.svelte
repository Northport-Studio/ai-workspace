<script lang="ts">
	/*
	 * The composer (step F51, Pane's `.p-composer`): the text, its attachments as `.p-attach` tiles and object chips,
	 * and a bar with Attach (Upload, From Files, Link object), `@`, `#`, the model and Send. Paste takes images and links
	 * (`onpaste`); a drop of files attaches them. While a trigger is typed, its suggestions open over the field; ↑↓ move,
	 * Enter or Tab picks, Esc closes. Stateless: a page makes a `ComposerState` and spreads `composerProps(state)`.
	 *
	 * Used by the item conversation, Chat and the Ask panel. The small API: `value`, `attachments`, `onSubmit`, `model`,
	 * `placeholder`, and the `head`, `tools` and `actions` slots.
	 */
	import type { Snippet } from "svelte";
	import { Button, FileFinder, Icon, IconButton, Menu, MenuItem, ModelPicker, ObjectChip, Palette, type AgentAccountChoice, type FileFinderGroup, type IconName } from "@yard/shared/ui";
	import { pasteOf, type PasteData } from "./paste.ts";
	import type { Trigger } from "./triggers.ts";
	import type { ComposerAttachment, ComposerObject, ComposerSource, ComposerSuggestion } from "./types.ts";

	interface Props {
		value: string;
		attachments?: ComposerAttachment[];
		placeholder?: string;
		/** The agent and account it sends to; none hides the picker. */
		model?: { value: AgentAccountChoice; accounts: AgentAccountChoice[]; showAccount?: boolean; onchange: (v: AgentAccountChoice) => void } | null;
		onSubmit: () => void;
		/** Send's word, and Enter or ⌘↵ to send. */
		submitLabel?: string;
		submitIcon?: IconName;
		/** Send steps back to secondary when another button holds the view's one primary (a split detail beside it). */
		submitVariant?: "primary" | "secondary";
		sendOn?: "enter" | "mod-enter";
		/** Send is pressed (a spinner). */
		busy?: boolean;
		/** Send can go: there is something to send and no upload in flight. */
		ready?: boolean;
		disabled?: boolean;
		error?: string | null;
		/** The attach sources in the paperclip's menu. */
		sources?: ComposerSource[];
		/** From Files: the finder's query and hits. */
		files?: { query: string; groups: FileFinderGroup[]; loading?: boolean; onquery: (q: string) => void; onpick: (path: string) => void } | null;
		/** Link object: the palette's query and objects. */
		objects?: { query: string; items: ComposerObject[]; loading?: boolean; onquery: (q: string) => void; onpick: (obj: ComposerObject) => void } | null;
		trigger?: Trigger | null;
		suggestions?: ComposerSuggestion[];
		/** Where the caret goes after a pick. */
		caret?: number | null;
		rows?: number;
		autofocus?: boolean;
		compact?: boolean;
		label?: string;
		oninput: (value: string, caret: number | null) => void;
		onfiles?: (files: File[]) => void;
		onpaste?: (data: PasteData) => boolean;
		onremove?: (id: string) => void;
		onpick?: (s: ComposerSuggestion) => void;
		ondismiss?: () => void;
		onescape?: () => void;
		/** A row over the field (a reply's quote, "To the agent"). */
		head?: Snippet;
		/** More buttons in the bar, after `@` and `#`. */
		tools?: Snippet;
		/** Replaces Send (Queue, Stop while an agent works). */
		actions?: Snippet;
		class?: string;
	}

	let {
		value,
		attachments = [],
		placeholder = "Write a message, @ to mention, # to link an object",
		model = null,
		onSubmit,
		submitLabel = "Send",
		submitIcon = "arrow-up",
		submitVariant = "primary",
		sendOn = "enter",
		busy = false,
		ready,
		disabled = false,
		error = null,
		sources = ["upload", "files", "link"],
		files = null,
		objects = null,
		trigger = null,
		suggestions = [],
		caret = null,
		rows = 2,
		autofocus = false,
		compact = false,
		label = "Message",
		oninput,
		onfiles,
		onpaste,
		onremove,
		onpick,
		ondismiss,
		onescape,
		head,
		tools,
		actions,
		class: klass = "",
	}: Props = $props();
	const uid = $props.id();
	const listId = `composer-suggest-${uid}`;

	let field = $state<HTMLTextAreaElement | null>(null); // ui-state: the textarea, for focus, the caret and its height
	let picker = $state<HTMLInputElement | null>(null); // ui-state: the hidden file input Upload opens
	let attachAnchor = $state<HTMLElement | null>(null); // ui-state: the paperclip while its menu is open
	let finding = $state<"files" | "link" | null>(null); // ui-state: From Files or Link object is open
	let dropping = $state(0); // ui-state: files are dragged over the composer (enter/leave depth)
	let active = $state(0); // ui-state: the highlighted suggestion

	const canSend = $derived(!disabled && !busy && (ready ?? (value.trim() !== "" || attachments.length > 0)));
	const open = $derived(!!trigger && suggestions.length > 0);
	const uploads = $derived(attachments.filter((a) => a.kind !== "link"));
	const links = $derived(attachments.filter((a): a is Extract<ComposerAttachment, { kind: "link" }> => a.kind === "link"));
	const TRIGGER_LABEL = { "@": "People and agents", "#": "Objects", "/": "Commands" } as const;

	$effect(() => {
		void suggestions;
		active = 0;
	});
	// A pick moves the caret after the token it put in.
	$effect(() => {
		if (caret == null || !field) return;
		const el = field;
		const at = caret;
		queueMicrotask(() => {
			el.focus();
			el.setSelectionRange(at, at);
		});
	});
	$effect(() => {
		if (autofocus) field?.focus();
	});
	// The field grows with its text, up to a third of the window.
	$effect(() => {
		void value;
		if (!field) return;
		field.style.height = "auto";
		field.style.height = `${Math.min(field.scrollHeight, Math.max(160, window.innerHeight / 3))}px`;
	});

	function keydown(e: KeyboardEvent) {
		if (open) {
			if (e.key === "ArrowDown" || e.key === "ArrowUp") {
				e.preventDefault();
				active = (active + (e.key === "ArrowDown" ? 1 : suggestions.length - 1)) % suggestions.length;
				return;
			}
			if (e.key === "Enter" || e.key === "Tab") {
				e.preventDefault();
				const s = suggestions[active];
				if (s) onpick?.(s);
				return;
			}
			if (e.key === "Escape") {
				e.preventDefault();
				e.stopPropagation();
				ondismiss?.();
				return;
			}
		}
		if (e.key === "Escape") {
			onescape?.();
			return;
		}
		// ⌘U: Upload file…
		if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "u" && canUpload) {
			e.preventDefault();
			picker?.click();
			return;
		}
		if (e.key !== "Enter" || e.isComposing) return;
		const mod = e.metaKey || e.ctrlKey;
		if (sendOn === "enter" ? !e.shiftKey : mod) {
			e.preventDefault();
			if (canSend) onSubmit();
		}
	}

	function paste(e: ClipboardEvent) {
		if (!onpaste) return;
		if (onpaste(pasteOf(e))) e.preventDefault();
	}

	const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");
	function drop(e: DragEvent) {
		dropping = 0;
		if (!hasFiles(e) || !onfiles) return;
		e.preventDefault();
		const list = Array.from(e.dataTransfer?.files ?? []);
		if (list.length) onfiles(list);
	}

	function insert(char: "@" | "#") {
		if (!field) return;
		const at = field.selectionStart ?? value.length;
		const pad = at > 0 && !/\s/.test(value[at - 1] ?? "") ? " " : "";
		const next = `${value.slice(0, at)}${pad}${char}${value.slice(at)}`;
		oninput(next, at + pad.length + 1);
		const caretAt = at + pad.length + 1;
		queueMicrotask(() => {
			field?.focus();
			field?.setSelectionRange(caretAt, caretAt);
		});
	}

	function chooseSource(source: ComposerSource) {
		attachAnchor = null;
		if (source === "upload") picker?.click();
		else finding = source;
	}

	// The paperclip's rows that can work here: Upload needs `onfiles`, From Files and Link object their pickers.
	const canUpload = $derived(sources.includes("upload") && !!onfiles);
	const canFiles = $derived(sources.includes("files") && !!files);
	const canLink = $derived(sources.includes("link") && !!objects);
	const canPasteShot = $derived(canUpload && typeof navigator !== "undefined" && typeof navigator.clipboard?.read === "function");
	const canAttach = $derived(canUpload || canFiles || canLink);

	/** "Paste screenshot": the images on the clipboard, attached as files (the browser asks to read it). */
	async function pasteScreenshot() {
		attachAnchor = null;
		try {
			const out: File[] = [];
			for (const item of await navigator.clipboard.read()) {
				const type = item.types.find((t) => t.startsWith("image/"));
				if (!type) continue;
				const blob = await item.getType(type);
				out.push(new File([blob], `screenshot-${out.length + 1}.${type.slice(6) || "png"}`, { type }));
			}
			if (out.length) onfiles?.(out);
		} catch {
			// Refused or empty: ⌘V in the field still pastes.
		}
		field?.focus();
	}

	const size = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
	const objectRows = $derived((objects?.items ?? []).map((o) => ({ id: o.ref, label: o.key ? `${o.key} ${o.title}` : o.title, icon: OBJ_ICON[o.type] ?? "link", type: o.type })));
	const OBJ_ICON: Partial<Record<string, IconName>> = { issue: "circle-dot", doc: "file-text", file: "file", prototype: "app-window", canvas: "layout-dashboard", flow: "workflow", run: "play", app: "app-window", person: "user", message: "message-square" };
</script>

<div
	class={["p-composer", "cmp", klass]}
	class:is-drop={dropping > 0}
	class:compact
	role="group"
	aria-label={label}
	ondragenter={(e) => hasFiles(e) && (dropping += 1)}
	ondragleave={(e) => hasFiles(e) && (dropping = Math.max(0, dropping - 1))}
	ondragover={(e) => hasFiles(e) && e.preventDefault()}
	ondrop={drop}
	data-composer
>
	{#if head}{@render head()}{/if}
	{#if attachments.length}
		<div class="p-composer-files" data-composer-files>
			{#each uploads as a (a.id)}
				<span class={["p-attach", a.kind === "upload" && !a.path && !a.error && "is-uploading"]} data-attach={a.kind} title={a.kind === "upload" && a.error ? a.error : a.name}>
					{#if a.kind === "upload" && a.preview}<img class="p-attach-thumb" src={a.preview} alt="" />{:else}<Icon name={a.kind === "file" ? "file" : a.kind === "upload" && a.error ? "triangle-alert" : "paperclip"} class="p-i" />{/if}
					<span class="p-attach-name">{a.name}</span>
					{#if a.kind === "upload"}
						<span class="p-attach-size">{a.error ? "failed" : a.path ? size(a.size) : `${Math.round(a.progress * 100)}%`}</span>
					{:else}
						<span class="p-attach-size">Files</span>
					{/if}
					{#if onremove}<IconButton label={`Remove ${a.name}`} size={18} onclick={() => onremove(a.id)}><Icon name="x" class="p-i xs" /></IconButton>{/if}
				</span>
			{/each}
			{#each links as l (l.id)}
				<ObjectChip type={l.type === "link" ? "file" : l.type} icon={l.type === "link" ? "link" : undefined} title={l.title} href={l.href ?? undefined} onremove={onremove ? () => onremove(l.id) : undefined} data-attach="link" />
			{/each}
		</div>
	{/if}
	<div class="p-composer-drop" aria-hidden="true"><Icon name="upload" class="p-i" /> Drop to attach</div>
	<div class="field">
		<textarea
			bind:this={field}
			{value}
			{placeholder}
			{rows}
			{disabled}
			aria-label={label}
			aria-autocomplete="list"
			role="combobox"
			aria-controls={listId}
			aria-expanded={open}
			oninput={(e) => oninput(e.currentTarget.value, e.currentTarget.selectionStart)}
			onclick={(e) => oninput(e.currentTarget.value, e.currentTarget.selectionStart)}
			onkeydown={keydown}
			onpaste={paste}
			data-composer-field
		></textarea>
		{#if open && trigger}
			<div class="p-menu static suggest" id={listId} role="listbox" aria-label={TRIGGER_LABEL[trigger.char]} data-composer-suggest={trigger.char}>
				{#each suggestions as s, i (s.id)}
					<div class={["p-mi", i === active && "is-active"]} role="option" tabindex="-1" aria-selected={i === active} onmousedown={(e) => { e.preventDefault(); onpick?.(s); }} onmouseenter={() => (active = i)}>
						{#if s.icon}<Icon name={s.icon} class="p-i" />{/if}{s.label}{#if s.meta}<span class="p-mi-meta">{s.meta}</span>{/if}
					</div>
				{/each}
			</div>
		{/if}
	</div>
	{#if error}<div class="err p-c3" role="alert"><Icon name="triangle-alert" class="p-i xs" />{error}</div>{/if}
	<div class="p-composer-bar">
		{#if canAttach}
			<IconButton label="Attach (⌘U)" size={24} haspopup="menu" expanded={!!attachAnchor} onclick={(e) => (attachAnchor = attachAnchor ? null : (e.currentTarget as HTMLElement))} data-composer-attach><Icon name="paperclip" class="p-i" /></IconButton>
		{/if}
		<IconButton label="Mention (@)" size={24} onclick={() => insert("@")}><Icon name="at-sign" class="p-i" /></IconButton>
		<IconButton label="Link an object (#)" size={24} onclick={() => insert("#")}><Icon name="hash" class="p-i" /></IconButton>
		{#if tools}{@render tools()}{/if}
		<span class="p-grow"></span>
		{#if model}<ModelPicker value={model.value} accounts={model.accounts} showAccount={model.showAccount} align="end" onchange={model.onchange} />{/if}
		{#if actions}{@render actions()}{:else}
			<Button variant={submitVariant} size="sm" icon={submitIcon} loading={busy} disabled={!canSend} onclick={onSubmit} data-composer-send>{submitLabel}</Button>
		{/if}
	</div>
	<input bind:this={picker} type="file" multiple hidden onchange={(e) => { const list = Array.from(e.currentTarget.files ?? []); e.currentTarget.value = ""; if (list.length) onfiles?.(list); }} />
</div>

{#if attachAnchor}
	<Menu anchor={attachAnchor} label="Attach" placement="top-start" onclose={() => (attachAnchor = null)}>
		{#if canUpload}<MenuItem icon="upload" shortcut="⌘U" onselect={() => chooseSource("upload")}>Upload file…</MenuItem>{/if}
		{#if canPasteShot}<MenuItem icon="clipboard" shortcut="⌘V" onselect={() => void pasteScreenshot()}>Paste screenshot</MenuItem>{/if}
		{#if canFiles}<MenuItem icon="folder" onselect={() => chooseSource("files")}>Add from Files…</MenuItem>{/if}
		{#if canLink}<MenuItem icon="link" shortcut="#" onselect={() => chooseSource("link")}>Link an object…</MenuItem>{/if}
	</Menu>
{/if}

{#if finding === "files" && files}
	<FileFinder variant="palette" open query={files.query} groups={files.groups} loading={files.loading} placeholder="Attach a file from Files" onquery={files.onquery} onpick={(id) => { files.onpick(id); finding = null; }} onclose={() => (finding = null)} />
{/if}
{#if finding === "link" && objects}
	<Palette open query={objects.query} items={objectRows} loading={objects.loading} placeholder="Link an item, doc, prototype…" label="Link object" onQuery={objects.onquery} onSelect={(row) => { const obj = objects.items.find((o) => o.ref === row.id); if (obj) objects.onpick(obj); finding = null; }} onClose={() => (finding = null)} />
{/if}

<style>
	.cmp {
		position: relative;
	}
	.field {
		position: relative;
	}
	.cmp textarea {
		max-height: 40vh;
		padding: var(--s2) var(--s2) var(--s1);
		background: transparent;
		color: var(--text);
		font: inherit;
	}
	.compact textarea {
		min-height: 28px;
	}
	.suggest {
		position: absolute;
		bottom: calc(100% + var(--s2));
		left: var(--s2);
		z-index: 20;
		min-width: 240px;
		box-shadow: var(--shadow-2), var(--pop-ring);
	}
	.err {
		display: flex;
		align-items: center;
		gap: var(--s1);
		padding: 0 var(--s2);
		color: var(--danger-text);
	}
</style>
