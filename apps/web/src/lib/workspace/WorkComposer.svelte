<script lang="ts">
	/*
	 * The work composer on the workspace's one draft (`WorkDraft`): the shared `Composer` in its `work` variant, with what
	 * it needs from the app: the agent picker hanging from its model pill, the branch of a repository chip, the context
	 * picker behind "+" and "A board", the repositories behind "A repository", and drops of anything with a `yard/ref`.
	 * The dock, Home and the board's bar all mount it.
	 */
	import type { Snippet } from "svelte";
	import { Composer, Icon, Menu, MenuItem, Popover, ProjectBranchChoice, REF_DRAG_TYPE, refOfDrop, type WorkMode, type WorkRef } from "@yard/shared/ui";
	import { branchTags } from "#lib/canvas/repo-branch-tags.ts";
	import AgentPickerPopover from "#lib/chat/AgentPickerPopover.svelte";
	import { workCommands } from "#lib/chat/composer-commands.ts";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import { chatFilesOf } from "#lib/chat/file-links.svelte.ts";
	import ContextPickerDialog from "./ContextPickerDialog.svelte";
	import { workRef, type ContextRef } from "./context-ref.ts";
	import type { WorkDraft } from "./work-draft.svelte.ts";

	interface Props {
		draft: WorkDraft;
		placeholder?: string;
		autofocus?: boolean;
		/** On the page itself (Home, the board's bar): ⌘J focuses it instead of opening the dock. */
		inline?: boolean;
		/** The dock's text box, to focus it from outside. */
		onfield?: (field: HTMLTextAreaElement) => void;
		onescape?: () => void;
		/** After something was started, in the mode it was started in. */
		onsent?: (mode: WorkMode) => void;
		head?: Snippet;
		banner?: Snippet;
		rows?: number;
	}

	let { draft, placeholder, autofocus = false, inline = false, onfield, onescape, onsent, head, banner, rows }: Props = $props();

	const session = $derived(draft.session);
	const agent = $derived(draft.agent);
	const sources = $derived(sourcesOf(session.workspace!.id));
	$effect(() => sources.use());
	const files = $derived(chatFilesOf(session.workspace!.id, null));
	$effect(() => files.use());
	const choices = $derived(draft.branchChoices);
	let field = $state<HTMLTextAreaElement | null>(null);
	let picker = $state<HTMLInputElement>();

	$effect(() => {
		if (!inline || !field) return;
		return draft.useInline(field);
	});
	// A repository chip's popover goes with its chip.
	$effect(() => {
		if (choices.open && !draft.chips.some((chip) => chip.branch?.open)) choices.open = null;
	});

	const commands = $derived(
		workCommands({
			modes: draft.modes,
			mode: (mode) => (draft.mode = mode),
			spec: () => ((draft.mode = "work"), (draft.specFirst = true)),
			model: () => (agent.anchor = field?.closest("[data-composer]")?.querySelector<HTMLElement>("[data-composer-model]") ?? null),
			attach: () => picker?.click(),
			discard: () => draft.discard(),
		}),
	);

	async function send() {
		const mode = draft.mode;
		if (await draft.send()) onsent?.(mode);
	}

	// Blocks dragged from the canvas (pointer drags, not browser ones) are told to it by the canvas (`WORK_DROP`).
	let dropZone = $state<HTMLElement>();
	let blocksOver = $state(false);
	$effect(() => {
		const zone = dropZone;
		if (!zone) return;
		const over = (event: Event) => (blocksOver = (event as CustomEvent<boolean>).detail);
		const drop = (event: Event) => {
			for (const ref of (event as CustomEvent<WorkRef[]>).detail) draft.add({ ...ref, sheetId: ref.sheetId ?? session.sheetId, boardId: ref.boardId ?? draft.place?.boardId ?? null });
		};
		zone.addEventListener("workrefover", over);
		zone.addEventListener("workrefdrop", drop);
		return () => {
			zone.removeEventListener("workrefover", over);
			zone.removeEventListener("workrefdrop", drop);
		};
	});

	const blocksOf = (refs: ContextRef[]) => refs.map((ref) => workRef(ref));
	const pickedBlocks = $derived<ContextRef[]>(draft.refs.flatMap((ref) => (ref.kind === "block" || ref.kind === "prototype" ? [{ id: ref.id, sheetId: ref.sheetId ?? null, type: (ref.blockType ?? (ref.kind === "prototype" ? "prototype" : "note")) as ContextRef["type"], title: ref.label, ...(ref.repoId ? { repoId: ref.repoId } : {}) }] : [])));
</script>

<div class="contents" data-work-drop bind:this={dropZone}>
<Composer
	variant="work"
	value={draft.text}
	placeholder={placeholder ?? draft.placeholder}
	{autofocus}
	{rows}
	attachments={draft.attachments}
	oninput={(value) => (draft.text = value)}
	onsend={() => void send()}
	onattach={(list) => draft.attach(list)}
	onremoveattachment={(id) => draft.removeAttachment(id)}
	attachFrom={[
		{ id: "board", label: "A board", icon: "board", run: () => (draft.picking = true) },
		{ id: "repo", label: "A repository", icon: "branch", run: () => (draft.repoMenu = field?.closest("[data-composer]")?.querySelector<HTMLElement>("[data-composer-attach]") ?? null) },
		{ id: "screenshot", label: "A screenshot", icon: "image", run: () => void draft.screenshot() },
	]}
	modelLabel={agent.label}
	onpickmodel={(anchor) => agent.toggle(anchor)}
	{commands}
	files={files.paths}
	onmention={(path) => draft.mentionFile(path)}
	mentions={draft.mentions}
	onmentionref={(id) => draft.mention(id)}
	chips={draft.chips}
	chipsNote={draft.chipsNote}
	onremovechip={(id) => draft.remove(id)}
	onaddchip={() => (draft.picking = true)}
	addChipLabel="Drag in docs, files, prototypes, projects, investigations"
	onbranch={(id, anchor) => draft.showBranch(id, anchor)}
	accepts={(types) => types.includes(REF_DRAG_TYPE)}
	ondropdata={(data) => {
		const ref = refOfDrop(data);
		if (ref) draft.add(ref);
	}}
	dictation={{ listening: draft.dictation.listening, supported: draft.dictation.supported, busy: draft.dictation.transcribing, ontoggle: () => draft.dictate() }}
	offline={!draft.online}
	mode={draft.mode}
	modes={draft.modes}
	onmode={(mode) => (draft.mode = mode)}
	specFirst={draft.specFirst}
	onspecfirst={(on) => (draft.specFirst = on)}
	roundChip={draft.mode === "refine" ? draft.place?.refine?.chip() : undefined}
	specify={{ open: draft.specifyOpen, prefs: draft.prefs, summary: draft.specifySummary, ontoggle: (open) => (draft.specifyOpen = open), onchange: (prefs) => (draft.prefs = { ...prefs, also: [...prefs.also] }) }}
	sending={draft.busy}
	blocked={draft.blocked}
	onfield={(element) => ((field = element), onfield?.(element))}
	{onescape}
	{head}
	{banner}
	dropHint={blocksOver}
/>
</div>
<input bind:this={picker} type="file" multiple hidden tabindex="-1" aria-label="Attach files" onchange={(event) => {
	const input = event.currentTarget as HTMLInputElement;
	draft.attach([...(input.files ?? [])]);
	input.value = "";
}} />

{#if agent.anchor}
	<AgentPickerPopover {agent} anchor={agent.anchor} onclose={() => (agent.anchor = null)} />
{/if}

{#if draft.repoMenu}
	<Menu anchor={draft.repoMenu} placement="top-start" width={280} label="A repository" onclose={() => (draft.repoMenu = null)}>
		{#each sources.repos as mounted (mounted.repo.id)}
			<MenuItem onselect={() => ((draft.repoMenu = null), draft.add({ kind: "repo", id: mounted.repo.id, repoId: mounted.repo.id, label: mounted.repo.fullName.split("/").pop() ?? mounted.repo.fullName }))}>
				{#snippet leading()}<Icon name="branch" size={16} class="flex-none text-fg-muted" />{/snippet}
				<span class="truncate" data-work-repo={mounted.repo.id}>{mounted.repo.fullName}</span>
			</MenuItem>
		{:else}
			<p class="m-0 px-3 py-2 text-small text-fg-muted">No repositories on this workspace yet.</p>
		{/each}
	</Menu>
{/if}

{#if draft.picking}
	<ContextPickerDialog {session} title="Context for this work" initial={pickedBlocks} canvases={draft.refs.filter((ref) => ref.kind === "canvas").map((ref) => ref.id)} oncanvases={(ids) => draft.setCanvases(ids.map((id) => ({ kind: "canvas", id, label: session.sheets?.items.find((sheet) => sheet.id === id)?.name || "Canvas" })))} confirm={(count) => `Use ${count} ${count === 1 ? "item" : "items"}`} onconfirm={(refs) => ((draft.picking = false), draft.setBlocks(blocksOf(refs)))} onclose={() => (draft.picking = false)} />
{/if}

{#if choices.open}
	{@const open = choices.open}
	{@const mounted = sources.repos.find((entry) => entry.repo.id === open.repoId)}
	{@const choice = choices.of(open.repoId)}
	{@const list = choices.list(open.repoId)}
	{@const projectBranches = sources.containers.flatMap((c) => (c.closedAt ? [] : c.repos.filter((r) => r.repoId === open.repoId && r.mode === "worktree" && !r.worktreeRemoved).map((r) => r.branch)))}
	<Popover anchor={open.anchor} placement="top-start" width={380} padding={0} maxHeight={480} label="Where the project starts" onclose={() => (choices.open = null)}>
		<div class="flex flex-col" data-request-branch-popover={open.repoId}>
			<div class="flex flex-col border-b border-line px-3 py-2">
				<span class="text-body font-semibold text-fg">Where the project starts</span>
				<span class="truncate font-mono text-small text-fg-muted">{mounted?.repo.fullName ?? ""}</span>
			</div>
			<ProjectBranchChoice
				kinds={["new", "existing"]}
				defaultBranch={mounted?.branch ?? "main"}
				kind={choice.kind}
				branch={choice.kind === "new" ? "" : choice.branch}
				branches={choices.matching(open.repoId)}
				details={list.details}
				tags={branchTags({ names: list.names, defaultBranch: mounted?.repo.defaultBranch, pulls: list.pulls, projects: projectBranches })}
				loading={list.loading}
				error={list.error}
				query={choices.query}
				onquery={(value) => (choices.query = value)}
				onkind={(kind) => {
					choices.setKind(open.repoId, kind);
					if (kind === "new") choices.open = null;
				}}
				onpick={(name) => choices.pick(open.repoId, name)}
			/>
			{#if mounted}
				<p class="m-0 flex gap-2 border-t border-line px-3 py-2 text-small text-fg-muted" data-request-branch-into>
					<Icon name="merge" size={14} class="mt-0.5 flex-none" /><span>Either way, the pull request goes into <span class="font-mono text-fg">{mounted.repo.defaultBranch}</span>, the default branch.</span>
				</p>
			{/if}
		</div>
	</Popover>
{/if}
