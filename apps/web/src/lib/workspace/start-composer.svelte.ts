/**
 * What the `start` Composer shows and does for the workspace's one draft (`WorkDraft`): Home, a sheet's bar and the
 * new-project dialog read the same props. Call while the component starts; its effects last as long as it does.
 * `StartPopovers` draws what hangs from it.
 */
import type { ComponentProps, Snippet } from "svelte";
import type { Composer, WorkMode } from "@yard/shared/ui";
import { dragKinds, refsOfDrop } from "@yard/shared/ui";
import { workCommands } from "#lib/chat/composer-commands.ts";
import { chatFilesOf } from "#lib/chat/file-links.svelte.ts";
import type { DraftSystem } from "./draft.svelte.ts";
import type { WorkDraft } from "./work-draft.svelte.ts";

export interface StartComposerOptions {
	draft: WorkDraft & Partial<Pick<DraftSystem, "createEmpty" | "openSetup">>;
	placeholder?: string;
	autofocus?: boolean;
	/** On the page itself (Home, a sheet's bar): ⌘J focuses it. */
	inline?: boolean;
	/** Home's box: Start and Create empty, with what it starts as in the set-up instead of a row of modes. */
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
		if (current.branchChoices.open && !current.barOpen && !current.chips.some((chip) => chip.branch?.open || chip.group?.some((member) => member.branch?.open))) current.branchChoices.open = null;
	});
	$effect(() => draft().seedPinnedBranches());

	/** Home's box while it starts a plain project; another mode or a spec brings back the row that says so. */
	const plain = () => !!get().plain && draft().mode === "work" && !draft().specFirst;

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
			return options.draft.mode === "goal" ? options.draft.placeholder : (options.placeholder ?? options.draft.placeholder);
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
		oninput: (value: string) => (draft().text = value),
		onsend: () => {
			const options = get();
			if (options.onsubmit) options.onsubmit();
			else void send();
		},
		onattach: (list: File[]) => draft().attach(list),
		onremoveattachment: (id: string) => draft().removeAttachment(id),
		onretryattachment: (id: string) => draft().retryAttachment(id),
		get attachFrom() {
			const current = draft();
			return [
				{ id: "board", label: "From the workspace", icon: "board" as const, run: () => (current.picking = true) },
				{ id: "repo", label: "A repository", icon: "branch" as const, run: () => (current.repoMenu = inBox("attach")) },
				{ id: "screenshot", label: "A screenshot", icon: "image" as const, run: () => void current.screenshot() },
			];
		},
		get modelLabel() {
			return draft().agent.modelName ?? draft().agent.label;
		},
		get modelProvider() {
			return draft().agent.provider;
		},
		onpickmodel: (anchor: HTMLElement) => draft().agent.toggle(anchor),
		get commands() {
			const current = draft();
			return workCommands({
				modes: current.modes,
				mode: (mode) => (current.mode = mode),
				spec: () => ((current.mode = "work"), (current.specFirst = true)),
				model: () => (current.agent.anchor = inBox("model")),
				attach: () => inBox("picker")?.click(),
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
		get onmode() {
			return plain() ? undefined : (mode: WorkMode) => (draft().mode = mode);
		},
		get startLabel() {
			return plain() ? "Start" : undefined;
		},
		get onempty() {
			const empty = draft().createEmpty;
			return plain() && empty ? () => void empty.call(draft()) : undefined;
		},
		get onsetup() {
			const setup = draft().openSetup;
			return plain() && setup ? () => setup.call(draft()) : undefined;
		},
		get note() {
			return plain() ? "The project gets its own directory and a worktree in each repository; your checkout stays as it is." : undefined;
		},
		get specFirst() {
			return draft().specFirst;
		},
		get onspecfirst() {
			return plain() ? undefined : (on: boolean) => (draft().specFirst = on);
		},
		get roundChip() {
			const current = draft();
			return current.mode === "refine" ? current.place?.refine?.chip() : undefined;
		},
		get specify() {
			const current = draft();
			return { open: current.specifyOpen, prefs: current.prefs, summary: current.specifySummary, ontoggle: (open: boolean) => (current.specifyOpen = open), onchange: (prefs: typeof current.prefs) => (current.prefs = { ...prefs, also: [...prefs.also] }) };
		},
		get alwaysAsk() {
			return draft().alwaysAsk;
		},
		onalwaysask: (items: WorkDraft["alwaysAsk"]) => (draft().alwaysAsk = items),
		get autonomy() {
			return draft().autonomy;
		},
		onautonomy: (value: WorkDraft["autonomy"]) => (draft().autonomy = value),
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
