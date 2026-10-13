<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/** What comes back from a request. */
	export type RequestKind = "work" | "spec" | "prototype" | "investigate" | "chat";

	/** A block in the request's context. */
	export interface RequestChip {
		id: string;
		/** What it is, said before its title: Note, Repository, Group. */
		kind: string;
		title: string;
		/** A pinned block: it carries a pin. */
		pinned?: boolean;
		/**
		 * A repository a new project gets a worktree of: where the project starts (`new from main`, or an existing
		 * branch), a button inside the chip; `open` while its popover is.
		 */
		branch?: { label: string; open: boolean };
	}

	/**
	 * What the line under the bar says of the branches, for a kind that makes a project: a new branch from `branch` or
	 * an existing `branch` as it is, and `into`, where the pull request goes. `missing`: the repository whose existing
	 * branch is still to be picked.
	 */
	export interface RequestBranchLine {
		kind: "new" | "existing";
		branch: string;
		into: string;
		missing?: string | null;
	}

	export const REQUEST_KINDS: { value: RequestKind; label: string; icon: IconName; action: string; card: string; line: string }[] = [
		{ value: "work", label: "Work now", icon: "play", action: "Start work", card: "A fix or a small change. An agent starts at once in its own branch.", line: "For a fix or a small change. An agent starts at once in its own project and branch." },
		{ value: "spec", label: "Write a spec", icon: "file-text", action: "Write spec", card: "A larger task. You get a plan to edit before any code is written.", line: "For a larger task. You get a plan to edit before any code is written." },
		{ value: "prototype", label: "Prototype", icon: "layers", action: "Build prototype", card: "Something new. You get screens to review and comment on.", line: "For something new. You get screens to review and comment on." },
		{ value: "investigate", label: "Investigate", icon: "search", action: "Investigate", card: "A question. The answer is posted on a board tab, with a chat.", line: "For a question. The answer is posted on a board tab, with a chat of its own." },
		{ value: "chat", label: "Ask in chat", icon: "chat", action: "Ask in chat", card: "A quick question. Your board chat opens with these blocks.", line: "For a quick question or a talk-through. Your board chat opens with these blocks as context." },
	];
</script>

<script lang="ts">
	/*
	 * The one field a request is made with, the same on Home and on a board: the context as chips, what you want in
	 * words, and what comes back (work now, a spec, a prototype, an investigation). `cards` is Home's layout, with a card
	 * per kind; `bar` is the board's, a compact bar with the kinds in one row and the chosen kind's sentence under it.
	 * The primary button's word follows the kind.
	 */
	import OptionCard from "../controls/OptionCard.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Button from "../Button.svelte";
	import type { ComposerAttachment } from "./Composer.svelte";

	interface Props {
		layout: "cards" | "bar";
		value: string;
		placeholder: string;
		chips: RequestChip[];
		/** Said after the chips: "Your pinned blocks". */
		chipsNote?: string;
		kind: RequestKind;
		/** The kinds offered; when left out, all of them (Ask in chat only in the bar: Home has no board chat beside it). */
		kinds?: RequestKind[];
		/** Files that go with this request only. */
		attachments?: ComposerAttachment[];
		/** Text of the model button, `Claude Opus, High`; left out, there is none. */
		modelLabel?: string;
		/** The request is being sent. */
		busy?: boolean;
		/** Nothing can be sent, and why (the runner is offline, a viewer). */
		blocked?: string | null;
		autofocus?: boolean;
		oninput: (value: string) => void;
		onkind: (kind: RequestKind) => void;
		onsubmit: () => void;
		onremovechip: (id: string) => void;
		/** "Edit context": the picker. */
		oneditcontext?: () => void;
		onattach?: (files: File[]) => void;
		onremoveattachment?: (id: string) => void;
		/** Receives the model button so the parent can hang the picker from it. */
		onpickmodel?: (anchor: HTMLElement) => void;
		/** The mic button; left out, there is none. */
		dictation?: { listening: boolean; supported: boolean; busy?: boolean; ontoggle: () => void };
		/** The bar can be put away (a board, with nothing selected). */
		onclose?: () => void;
		/** A chip's branch button was pressed: its popover hangs from `anchor`. */
		onbranch?: (chipId: string, anchor: HTMLElement) => void;
		/** The branches the line under the bar names (the bar, Work now and Write a spec). */
		branchLine?: RequestBranchLine | null;
	}

	let { layout, value, placeholder, chips, chipsNote, kind, kinds, attachments = [], modelLabel, busy = false, blocked = null, autofocus = false, oninput, onkind, onsubmit, onremovechip, oneditcontext, onattach, onremoveattachment, onpickmodel, dictation, onclose, onbranch, branchLine = null }: Props = $props();

	const uid = $props.id();
	const offered = $derived(REQUEST_KINDS.filter((item) => (kinds ? kinds.includes(item.value) : item.value !== "chat" || layout === "bar")));
	const chosen = $derived(REQUEST_KINDS.find((item) => item.value === kind) ?? REQUEST_KINDS[0]!);
	const uploading = $derived(attachments.some((file) => file.progress !== undefined && file.progress < 1));
	// Ask in chat goes with no text too: the chat opens with the blocks, ready to type in.
	const ready = $derived((value.trim().length > 0 || kind === "chat") && !busy && !blocked && !uploading && !branchLine?.missing);
	let fileInput = $state<HTMLInputElement>();
	let field = $state<HTMLTextAreaElement>();

	$effect(() => {
		if (autofocus) field?.focus({ preventScroll: true });
	});

	function keydown(event: KeyboardEvent) {
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && ready) {
			event.preventDefault();
			onsubmit();
		} else if (event.key === "Escape" && onclose && !value) {
			event.preventDefault();
			onclose();
		}
	}

	/** Files pasted or dropped are attached, as the paperclip does; pasted text stays text. */
	let dragDepth = $state(0);

	function paste(event: ClipboardEvent) {
		const files = [...(event.clipboardData?.files ?? [])];
		if (!onattach || files.length === 0) return;
		event.preventDefault();
		onattach(files);
	}

	const hasFiles = (event: DragEvent) => !!onattach && [...(event.dataTransfer?.types ?? [])].includes("Files");

	// The board under the field makes a block of a dropped file: a drop here stops before it gets there.
	function dragenter(event: DragEvent) {
		if (!hasFiles(event)) return;
		event.preventDefault();
		event.stopPropagation();
		dragDepth += 1;
	}

	function dragover(event: DragEvent) {
		if (!hasFiles(event)) return;
		event.preventDefault();
		event.stopPropagation();
	}

	function dragleave(event: DragEvent) {
		if (!hasFiles(event)) return;
		event.stopPropagation();
		dragDepth = Math.max(0, dragDepth - 1);
	}

	function drop(event: DragEvent) {
		if (!hasFiles(event)) return;
		event.preventDefault();
		event.stopPropagation();
		dragDepth = 0;
		const files = [...(event.dataTransfer?.files ?? [])];
		if (files.length) onattach?.(files);
	}

	function picked(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const files = [...(input.files ?? [])];
		input.value = "";
		if (files.length) onattach?.(files);
	}

	/** Arrow keys move between the kinds, as in any radio group. */
	function kindKey(event: KeyboardEvent) {
		const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
		if (!step) return;
		event.preventDefault();
		const at = offered.findIndex((item) => item.value === kind);
		const next = offered[(at + step + offered.length) % offered.length]!;
		onkind(next.value);
		(event.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-request-kind="${next.value}"]`)?.focus();
	}
</script>

{#snippet chipRow()}
	<div class={["flex flex-wrap items-center gap-1.5", layout === "bar" && "pl-1"]} data-request-context>
		<span class="text-small text-fg-muted">Context</span>
		{#each chips as chip (chip.id)}
			<span class="inline-flex h-7 min-w-0 max-w-full flex-none items-center gap-1.5 rounded-control border border-line bg-bg-subtle pl-2 pr-1 text-small text-fg" data-request-chip={chip.id} data-pinned={chip.pinned ? "" : undefined}>
				{#if chip.pinned}<Icon name="pin" size={14} class="flex-none text-fg-muted" label="Pinned" />{/if}
				<span class="flex-none text-fg-muted">{chip.kind}</span>
				<span class="max-w-[200px] truncate" title={chip.title}>{chip.title}</span>
				{#if chip.branch}
					<button
						type="button"
						aria-haspopup="dialog"
						aria-expanded={chip.branch.open}
						aria-label="Where the project starts in {chip.title}: {chip.branch.label}"
						title="Where the project starts"
						class={["-my-px ml-0.5 inline-flex h-7 min-w-0 items-center gap-1 border-y-0 border-l border-r-0 border-line px-1.5 font-mono text-small text-fg hover:bg-surface-hover", chip.branch.open ? "bg-surface-active" : "bg-transparent"]}
						data-request-chip-branch={chip.branch.label}
						onclick={(event) => onbranch?.(chip.id, event.currentTarget)}
					>
						<Icon name="branch" size={14} class="flex-none text-fg-muted" /><span class="max-w-[200px] truncate">{chip.branch.label}</span><Icon name="chevron-down" size={14} class="flex-none text-fg-muted" />
					</button>
				{/if}
				<button type="button" aria-label="Remove {chip.title}" class="grid size-5 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg max-sm:size-7" onclick={() => onremovechip(chip.id)}><Icon name="close" size={14} /></button>
			</span>
		{/each}
		{#if chips.length === 0 && !chipsNote}<span class="text-small text-fg-muted" data-request-context-empty>Nothing yet</span>{/if}
		{#if chipsNote}<span class="text-small text-fg-muted">{chipsNote}</span>{/if}
		<span class="flex-1"></span>
		{#if layout === "bar" && onattach}
			<Button variant="ghost" size="sm" title="Upload a file for this request only, without adding it to a board" onclick={() => fileInput?.click()}><Icon name="paperclip" size={16} />Attach</Button>
		{/if}
		{#if oneditcontext}
			<span class="flex flex-none" data-request-edit-context><Button variant={layout === "cards" ? "secondary" : "ghost"} size="sm" title="Pick blocks from any board, or drop the pinned ones" onclick={oneditcontext}><Icon name="sliders" size={16} />Edit context</Button></span>
		{/if}
		{#if onclose}<IconButton label="Close" size={32} onclick={onclose}><Icon name="close" size={16} /></IconButton>{/if}
	</div>
{/snippet}

{#snippet files()}
	{#if attachments.length > 0}
		<ul class="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Attached files" data-request-attachments>
			{#each attachments as file (file.id)}
				{@const pending = file.progress !== undefined && file.progress < 1}
				<li class="flex h-7 max-w-full items-center gap-1 overflow-hidden rounded-control border border-line bg-surface pl-2 pr-0.5 text-small text-fg" data-request-attachment={file.name}>
					<Icon name="paperclip" size={14} class="flex-none text-fg-muted" /><span class="min-w-0 truncate" title={file.name}>{file.name}</span>
					{#if pending}<span class="flex-none tabular-nums text-fg-muted">{Math.round((file.progress ?? 0) * 100)}%</span>{/if}
					<button type="button" aria-label="Remove {file.name}" class="grid size-6 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg" onclick={() => onremoveattachment?.(file.id)}><Icon name="close" size={14} /></button>
				</li>
			{/each}
		</ul>
	{/if}
{/snippet}

{#snippet text(rows: number)}
	<label class="sr-only" for="{uid}-text">What do you want to do</label>
	<textarea
		bind:this={field}
		id="{uid}-text"
		{rows}
		class="box-border max-h-[40vh] w-full resize-none rounded-control border border-line-strong bg-surface px-3 py-2 text-body text-fg [field-sizing:content] placeholder:text-fg-muted"
		{placeholder}
		{value}
		data-request-text
		oninput={(event) => oninput(event.currentTarget.value)}
		onkeydown={keydown}
		onpaste={paste}
	></textarea>
{/snippet}

{#snippet submit()}
	<span class="flex flex-none" data-request-submit={kind}><Button variant="primary" size="lg" disabled={!ready} loading={busy} title={blocked ?? undefined} onclick={onsubmit}>{chosen.action}</Button></span>
{/snippet}

{#snippet mic(size: number)}
	{#if dictation?.supported}
		<IconButton label={dictation.listening ? "Stop dictating" : "Dictate"} {size} active={dictation.listening} disabled={dictation.busy} onclick={dictation.ontoggle}><Icon name="mic" size={16} /></IconButton>
	{/if}
{/snippet}

<input bind:this={fileInput} type="file" multiple class="hidden" tabindex="-1" aria-hidden="true" onchange={picked} />

{#if layout === "cards"}
	<!-- svelte-ignore a11y_no_static_element_interactions (a drop target; the paperclip does the same by keyboard) -->
	<div class={["flex w-full flex-col gap-3 rounded-panel border bg-surface p-3", dragDepth > 0 ? "border-dashed border-focus" : "border-line-strong"]} data-request-field="cards" data-request-kind-chosen={kind} ondragenter={dragenter} ondragover={dragover} ondragleave={dragleave} ondrop={drop}>
		{@render chipRow()}
		{@render text(2)}
		{@render files()}
		<!-- svelte-ignore a11y_interactive_supports_focus -->
		<div class="grid grid-cols-4 gap-2 max-lg:grid-cols-2 max-sm:grid-cols-1" role="radiogroup" aria-label="What you get" onkeydown={kindKey}>
			{#each offered as item (item.value)}
				<span class="contents" data-request-kind={item.value}><OptionCard title={item.label} icon={item.icon} description={item.card} selected={item.value === kind} onselect={() => onkind(item.value)} /></span>
			{/each}
		</div>
		<div class="flex flex-wrap items-center gap-1.5">
			{#if modelLabel && onpickmodel}
				<button type="button" aria-haspopup="dialog" title="Choose model" class="h-8 min-w-0 truncate rounded-control border border-line bg-transparent px-2.5 text-small text-fg-muted hover:bg-surface-hover hover:text-fg max-sm:h-11" data-request-model onclick={(event) => onpickmodel(event.currentTarget)}>{modelLabel}</button>
			{/if}
			{#if onattach}<IconButton label="Attach files" size={32} onclick={() => fileInput?.click()}><Icon name="paperclip" size={16} /></IconButton>{/if}
			{@render mic(32)}
			<span class="flex-1"></span>
			{#if blocked}<span class="text-small text-warn-text" role="status" data-request-blocked>{blocked}</span>{/if}
			{@render submit()}
		</div>
	</div>
{:else}
	<!-- svelte-ignore a11y_no_static_element_interactions (a drop target; Attach does the same by keyboard) -->
	<div class={["flex w-full flex-col gap-2 rounded-panel border bg-surface p-2 shadow-overlay", dragDepth > 0 ? "border-dashed border-focus" : "border-line"]} data-request-field="bar" data-request-kind-chosen={kind} ondragenter={dragenter} ondragover={dragover} ondragleave={dragleave} ondrop={drop}>
		{@render chipRow()}
		{@render text(2)}
		{@render files()}
		<div class="flex flex-wrap items-center gap-2">
			<!-- svelte-ignore a11y_interactive_supports_focus -->
			<div class="flex items-center gap-0.5 rounded-control border border-line-strong p-0.5 max-sm:grid max-sm:w-full max-sm:grid-cols-2" role="radiogroup" aria-label="What you get" onkeydown={kindKey}>
				{#each offered as item (item.value)}
					{@const on = item.value === kind}
					<button type="button" role="radio" aria-checked={on} tabindex={on ? 0 : -1} class={["inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-control border-none px-2.5 text-small max-sm:h-11", on ? "bg-surface-active font-semibold text-fg" : "bg-transparent text-fg hover:bg-surface-hover"]} data-request-kind={item.value} onclick={() => onkind(item.value)}>
						<Icon name={item.icon} size={16} class="flex-none" />{item.label}
					</button>
				{/each}
			</div>
			<span class="flex-1"></span>
			{#if modelLabel && onpickmodel}
				<button type="button" aria-haspopup="dialog" title="Choose model" class="h-8 min-w-0 max-w-[160px] truncate rounded-control border border-line bg-transparent px-2.5 text-small text-fg-muted hover:bg-surface-hover hover:text-fg max-sm:h-11" data-request-model onclick={(event) => onpickmodel(event.currentTarget)}>{modelLabel}</button>
			{/if}
			{@render mic(36)}
			{@render submit()}
		</div>
		<p class={["m-0 pl-1 text-small", branchLine?.missing && !blocked ? "text-warn-text" : "text-fg-muted"]} data-request-line>
			{#if blocked}{blocked}
			{:else if branchLine?.missing}Pick the branch for {branchLine.missing}.
			{:else if branchLine?.kind === "existing"}An agent works on <span class="font-mono text-fg">{branchLine.branch}</span> as it is, then opens a pull request into <span class="font-mono text-fg">{branchLine.into}</span>.
			{:else if branchLine}{kind === "spec" ? "For a larger task. You get a plan to edit first, then an agent works" : "For a fix or a small change. An agent starts at once"} on a new branch from <span class="font-mono text-fg">{branchLine.branch}</span>, merging into <span class="font-mono text-fg">{branchLine.into}</span>.
			{:else}{chosen.line}{/if}
		</p>
	</div>
{/if}
