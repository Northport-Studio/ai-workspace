/**
 * What the `start` Composer shows and does for the workspace's one draft (`WorkDraft`): Home, a sheet's bar and the
 * new-project dialog read the same props. Call while the component starts; its effects last as long as it does.
 * `StartPopovers` draws what hangs from it.
 */
import type { ComponentProps, Snippet } from "svelte";
import type { Composer, WorkMode } from "@yard/shared/ui";
import { dragKinds, refKey, refsOfDrop } from "@yard/shared/ui";
import { workCommands } from "#lib/chat/composer-commands.ts";
import { canCaptureScreen } from "#lib/chat/screen-capture.ts";
import { chatFilesOf } from "#lib/chat/file-links.svelte.ts";
import type { WorkDraft } from "./work-draft.svelte.ts";
import { startHint } from "./start-hint.ts";
import { pasteTextRule } from "#lib/chat/paste-text.ts";
import { WORK_TEXT_MAX } from "./work-draft.svelte.ts";

export interface StartComposerOptions {
	draft: WorkDraft;
	placeholder?: string;
	autofocus?: boolean;
	/** On the page itself (Home, a sheet's bar): ⌘J focuses it. */
	inline?: boolean;
	/** Home's box: a project says Start, with Create empty beside it. */
	plain?: boolean;
	onescape?: () => void;
	/** After something was started, in the mode it was started in. */
	onsent?: (mode: WorkMode) => void;
	head?: Snippet;
	banner?: Snippet;
	rows?: number;
	/** Instead of the draft's own sending: the create dialog makes the project itself. */
	onsubmit?: () => void;
	sending?: boolean;
	/** Why sending is held, instead of the draft's reason. */
	blocked?: string | null;
	/** The primary button's word, instead of what the mode says ("Making 2 of 5…"). */
	startLabel?: string;
	/** It can be started with nothing typed (the Feedback dialog's "One per entry"). */
	ready?: boolean;
}

export function startComposer(get: () => StartComposerOptions): { props: ComponentProps<typeof Composer> } {
	let field = $state<HTMLTextAreaElement | null>(null);
	const draft = () => get().draft;
	const inBox = (name: string) => field?.closest("[data-composer]")?.querySelector<HTMLElement>(`[data-composer-${name}]`) ?? null;
	const files = $derived(chatFilesOf(draft().session.workspace!.id, null));
	$effect(() => files.use());
	$effect(() => {
		if (!get().inline || !field) return;
		return draft().useInline(field);
	});
	// A repository chip's popover goes with its chip.
	$effect(() => {
		const current = draft();
		if (current.branchChoices.open && !current.chips.some((chip) => chip.branch?.open)) current.branchChoices.open = null;
	});

	/** Home's box while it starts a project. */
	const plain = () => !!get().plain && draft().mode === "work";

	async function send() {
		const current = draft();
		const mode = current.mode;
		if (await current.send()) get().onsent?.(mode);
	}

	const props = {
		variant: "start" as const,
		get value() {
			return draft().text;
		},
		get placeholder() {
			const options = get();
			return options.placeholder ?? options.draft.placeholder;
		},
		get autofocus() {
			return get().autofocus ?? false;
		},
		get rows() {
			return get().rows;
		},
		get attachments() {
			return draft().attachments;
		},
		oninput: (value: string) => draft().type(value),
		onsend: () => {
			const options = get();
			if (options.onsubmit) options.onsubmit();
			else void send();
		},
		onattach: (list: File[]) => draft().attach(list),
		/** Long pasted text goes in as a file: at the person's threshold, or past what the request may hold. */
		get pasteText() {
			return pasteTextRule(WORK_TEXT_MAX);
		},
		onremoveattachment: (id: string) => draft().removeAttachment(id),
		onretryattachment: (id: string) => draft().retryAttachment(id),
		get attachFrom() {
			const current = draft();
			// "Add context" opens the workspace picker; the repository has its own picker in the bar. A screenshot where the
			// browser can capture a screen, as in a chat.
			return canCaptureScreen() ? [{ id: "screenshot", label: "A screenshot", icon: "image" as const, run: () => void current.screenshot() }] : [];
		},
		get modelLabel() {
			const agent = draft().agent;
			const provider = agent.provider;
			return (provider && agent.agents.find((entry) => entry.id === provider)?.label) || agent.label;
		},
		get modelProvider() {
			return draft().agent.provider;
		},
		get modelOpen() {
			return !!draft().agent.anchor;
		},
		onpickmodel: (anchor: HTMLElement) => draft().agent.toggle(anchor),
		/** Runs on: only where a project is made. */
		get machine() {
			const current = draft();
			if (current.mode !== "work") return null;
			return { label: current.machine.label, open: !!current.machine.anchor, onpick: (anchor: HTMLElement) => current.machine.toggle(anchor) };
		},
		get repository() {
			const current = draft();
			const repoId = current.contextRepoIds[0];
			const name = repoId ? current.context.find((ref) => ref.kind === "repo" && (ref.repoId ?? ref.id) === repoId)?.label : undefined;
			const more = current.contextRepoIds.length - 1;
			return {
				label: repoId ? `${name || "Repository"}${more > 0 ? ` and ${more} more` : ""}` : "Choose a repository",
				detail: repoId && current.branchKinds(repoId).length ? current.branchLabel(repoId) : undefined,
				open: !!current.repoMenu,
				onpick: (anchor: HTMLElement) => (current.repoMenu = current.repoMenu ? null : anchor),
			};
		},
		get hint() {
			return startHint(draft());
		},
		get commands() {
			const current = draft();
			return workCommands({
				modes: current.modes,
				mode: (mode) => current.choose(mode),
				spec: () => (current.choose("work"), (current.specFirst = true)),
				model: () => (current.agent.anchor = inBox("model")),
				attach: () => inBox("picker")?.click(),
				...(canCaptureScreen() ? { screenshot: () => void current.screenshot() } : {}),
				discard: () => current.discard(),
			});
		},
		get files() {
			return files.paths;
		},
		onmention: (path: string) => draft().mentionFile(path),
		get mentions() {
			return draft().mentions;
		},
		onmentionref: (id: string) => draft().mention(id),
		get chips() {
			return draft().chips;
		},
		onremovechip: (id: string) => draft().remove(id),
		get suggestedChips() {
			return draft().suggested.map((ref) => ({ id: refKey(ref), label: ref.label }));
		},
		onsuggestchip: (id: string) => draft().take(id),
		onaddchip: () => (draft().picking = true),
		addChipLabel: "Drag in docs, files, prototypes, projects",
		onbranch: (id: string, anchor: HTMLElement) => draft().showBranch(id, anchor),
		accepts: (types: readonly string[]) => dragKinds(types).items,
		ondropdata: (data: DataTransfer) => {
			for (const ref of refsOfDrop(data)) draft().add(ref);
		},
		ondropblocks: (refs: Parameters<WorkDraft["add"]>[0][]) => refs.forEach((ref) => draft().add(ref)),
		get dictation() {
			const current = draft();
			return { listening: current.dictation.listening, supported: current.dictation.supported, busy: current.dictation.transcribing, ontoggle: () => current.dictate() };
		},
		get offline() {
			return !draft().online;
		},
		get mode() {
			return draft().mode;
		},
		get modes() {
			return draft().modes;
		},
		onmode: (mode: WorkMode) => draft().choose(mode),
		get startLabel() {
			return get().startLabel ?? (plain() && !draft().specFirst ? "Start" : undefined);
		},
		get ready() {
			// From a spec block the spec is the request: it can be started with nothing typed.
			return get().ready ?? (draft().mode === "work" && !!draft().origin?.specBlockId);
		},
		get onempty() {
			return plain() ? () => void draft().createEmpty() : undefined;
		},
		get onstay() {
			return plain() ? () => void draft().startHere() : undefined;
		},
		// Start later: made as a draft, which starts with its first message (no scheduling: the API has none).
		get onlater() {
			return plain() ? () => void draft().createEmpty() : undefined;
		},
		get note() {
			return undefined;
		},
		get specFirst() {
			return draft().specFirst;
		},
		onspecfirst: (on: boolean) => (draft().specFirst = on),
		get direct() {
			return draft().directOn;
		},
		ondirect: (on: boolean) => (draft().direct = on),
		get roundChip() {
			const current = draft();
			return current.mode === "refine" ? current.place?.refine?.chip() : undefined;
		},
		get specify() {
			const current = draft();
			return { open: current.specifyOpen, prefs: current.prefs, summary: current.specifySummary, ontoggle: (open: boolean) => (current.specifyOpen = open), onchange: (prefs: typeof current.prefs) => (current.prefs = { ...prefs, also: [...prefs.also] }) };
		},

		get sending() {
			return get().sending ?? draft().busy;
		},
		get blocked() {
			const blocked = get().blocked;
			return blocked !== undefined ? blocked : draft().blocked;
		},
		onfield: (element: HTMLTextAreaElement) => (field = element),
		get onescape() {
			return get().onescape;
		},
		get head() {
			return get().head;
		},
		get banner() {
			return get().banner;
		},
	};
	return { props };
}
