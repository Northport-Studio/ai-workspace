<script lang="ts">
	/*
	 * "Create spec": what the new project should do, the blocks it starts from
	 * and the repositories it works in. Creating it starts the agent on spec.md
	 * or, with "Start right away", straight on the work with no spec.
	 * The selection may come from the workspace canvas or from another project's
	 * own canvas: blocks made there are taken into the workspace first.
	 */
	import { untrack } from "svelte";
	import {
		Banner,
		Button,
		Checkbox,
		DialogBody,
		DialogFooter,
		DialogHeader,
		InstructionsField,
		Modal,
		ModelPicker,
		Popover,
		Segmented,
		SelectionChips,
		WorktreeChecklist,
		type ComposerCommand,
		type FormatKind,
		type InstructionsAttachment,
		type PickerAgent,
		type WorktreeMode,
		type WorktreeRepo,
	} from "@yard/shared/ui";
	import { appendDictated, Dictation } from "#lib/chat/dictation.svelte.ts";
	import { chatFilesOf } from "#lib/chat/file-links.svelte.ts";
	import type { ProjectSource } from "#lib/canvas/repo-refs.ts";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import { AgentAccountsState } from "#lib/state/agent-accounts.svelte.ts";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import type { ContainerFlow, SpecRequest, WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { uploadFile } from "#lib/uploads.ts";

	interface Props {
		session: WorkspaceSession;
		/** The blocks that were selected when "Create spec" was pressed or, with `whole`, every block of the canvas that can be context. */
		blocks: SpecRequest["blocks"];
		/** Nothing was selected: the spec starts from the whole canvas. */
		whole?: boolean;
		/** The project whose canvas the selection was made on; null for the workspace canvas. */
		from?: SpecRequest["from"];
		/** The blocks are the ones `from` linked from the workspace ("Start a new project…" on a finished project). */
		linked?: boolean;
		/** Which flow it opens with: a spec first, or (`direct`) straight to work. */
		flow?: ContainerFlow;
		/** What an agent's spec action proposed: the instructions, the repositories to tick (by slug) and the files to attach. */
		initialInstructions?: string;
		initialRepos?: string[];
		initialAttachments?: string[];
		/** "New project from this" on a pull request or branch: that repository's worktree starts there (a pull request's: on its own branch). */
		source?: ProjectSource;
		oncreated: (container: ContainerDto) => void;
		onclose: () => void;
		/** The sheet the blocks are on (null: the first sheet, the workspace canvas). Its pinned blocks go in too. */
		sheetId?: string | null;
	}

	let { session, blocks, whole = false, from = null, sheetId = null, linked = false, flow = "spec", initialInstructions, initialRepos, initialAttachments, source, oncreated, onclose }: Props = $props();

	const workspace = $derived(session.workspace!);
	const containers = $derived(session.containerState!);

	let instructions = $state(untrack(() => initialInstructions ?? ""));
	/** Spec first, or start right away. The person can change it here whichever button opened the dialog. */
	let chosen = $state<ContainerFlow>(untrack(() => flow));
	const direct = $derived(chosen === "direct");
	const FLOWS = [
		{ value: "spec", label: "Spec first" },
		{ value: "direct", label: "Start right away" },
	];
	const title = $derived(direct ? "Work" : "Create spec");
	const what = $derived(direct ? "with its own worktrees, and starts working right away" : "with its own worktrees and spec.md");
	let chips = $state.raw(untrack(() => blocks));
	/** Repositories ticked, with the mode chosen for each. */
	let picked = $state.raw<Record<string, WorktreeMode>>({});
	let attachments = $state.raw<(InstructionsAttachment & { path?: string })[]>(untrack(() => (initialAttachments ?? []).map((path, i) => ({ id: `p${i}`, name: path.split("/").pop() || path, path }))));
	let fileInput = $state<HTMLInputElement>();
	let creating = $state(false);
	let error = $state<{ text: string; code: string | null } | null>(null);

	// Mounted repositories, shared with the code views and kept fresh while a clone finishes.
	const sources = $derived(sourcesOf(workspace.id));
	$effect(() => sources.use());

	/** Repositories the context names (repo and code blocks): the project always checks them out, as a worktree unless switched to read-only. */
	const contextRepos = $derived(new Set(chips.flatMap((chip) => (chip.repoId ? [chip.repoId] : []))));
	/** A pull request is worked on in a worktree on its own branch: never read-only. */
	const pinnedWorktree = (id: string) => !!source?.pull && source.repoId === id;
	/** Repositories marked read-only in the workspace: the project only ever reads them. */
	const readOnlyRepos = $derived(new Set(sources.repos.filter((mounted) => mounted.readOnly).map((mounted) => mounted.repo.id)));
	const modeOf = (id: string): WorktreeMode | undefined => {
		if (pinnedWorktree(id)) return "worktree";
		const mode = picked[id] ?? (contextRepos.has(id) || source?.repoId === id ? "worktree" : undefined);
		return mode && readOnlyRepos.has(id) ? "readonly" : mode;
	};
	/** Where the source repository's worktree starts, said next to it. */
	const sourceNote = $derived(source ? (source.pull ? `PR #${source.pull.number} · on ${source.branch}` : `from ${source.branch}`) : undefined);

	const repos = $derived<WorktreeRepo[]>(
		sources.repos
			.map((mounted) => ({
				id: mounted.repo.id,
				name: mounted.repo.fullName,
				checked: modeOf(mounted.repo.id) !== undefined,
				mode: modeOf(mounted.repo.id) ?? "worktree",
				disabled: mounted.status !== "ready",
				locked: (contextRepos.has(mounted.repo.id) || source?.repoId === mounted.repo.id) && mounted.status === "ready",
				readOnly: mounted.readOnly,
				note: mounted.status === "cloning" ? "still cloning…" : mounted.status === "error" ? "clone failed" : source?.repoId === mounted.repo.id ? sourceNote : contextRepos.has(mounted.repo.id) ? "from context" : undefined,
			}))
			// The ones the context brings come first.
			.sort((a, b) => Number(contextRepos.has(b.id)) - Number(contextRepos.has(a.id))),
	);
	const ready = $derived(new Set(sources.repos.filter((mounted) => mounted.status === "ready").map((mounted) => mounted.repo.id)));

	// The repositories a spec action named are ticked once, when the mounted list is first known.
	let seeded = false;
	$effect(() => {
		if (seeded || !sources.loaded) return;
		seeded = true;
		const wanted = untrack(() => initialRepos ?? []);
		const found = sources.repos.filter((mounted) => wanted.includes(mounted.repo.slug));
		if (found.length) untrack(() => (picked = { ...picked, ...Object.fromEntries(found.map((mounted) => [mounted.repo.id, "worktree" as const])) }));
	});

	function toggleRepo(id: string) {
		if (contextRepos.has(id) || source?.repoId === id) return;
		if (id in picked) {
			const { [id]: _gone, ...rest } = picked;
			picked = rest;
		} else picked = { ...picked, [id]: "worktree" };
	}

	// ── Agent and model ─────────────────────────────────────────────────
	const agents = new AgentAccountsState();
	void agents.load();
	/** Set once the person picks: until then the workspace's default (or their first connected agent) is used. */
	let choice = $state.raw<{ provider: string; model: string } | null>(null);
	let effortChoice = $state<string | null>(null);
	let pickerAnchor = $state<HTMLElement | null>(null);

	const connected = $derived(agents.catalog.filter((agent) => agents.activeFor(agent.provider, workspace.id)));
	const provider = $derived(choice?.provider ?? (workspace.defaultAgent && connected.some((agent) => agent.provider === workspace.defaultAgent) ? workspace.defaultAgent : (connected[0]?.provider ?? null)));
	const current = $derived(agents.catalog.find((agent) => agent.provider === provider) ?? null);
	const model = $derived((choice?.model ?? (provider === workspace.defaultAgent ? workspace.defaultModel : null)) || (current?.defaultModel ?? ""));
	const effort = $derived(effortChoice ?? (provider === workspace.defaultAgent ? (workspace.defaultEffort ?? "") : ""));
	const pickerAgents = $derived<PickerAgent[]>(
		agents.catalog
			// The scripted agent only shows where it is signed in (tests and demos).
			.filter((agent) => agent.provider !== "fake" || agents.activeFor(agent.provider, workspace.id))
			.map((agent) => ({ id: agent.provider, label: agent.name, connected: !!agents.activeFor(agent.provider, workspace.id), models: agent.models.map((m) => ({ id: m.id, label: m.name, hint: m.id === agent.defaultModel ? "Default" : undefined })) })),
	);
	const agentLabel = $derived(
		!agents.loaded
			? "Agent…"
			: current
				? [current.name, current.models.find((m) => m.id === model && m.id)?.name, current.efforts.includes(effort) ? effort : ""].filter(Boolean).join(" · ")
				: "No agent connected",
	);

	// ── Instructions ────────────────────────────────────────────────────
	let before = "";
	function input(value: string) {
		before = instructions;
		instructions = value;
	}

	/** "@ Block" puts an `@` at the caret; the title of a selected block that is not mentioned yet follows it. */
	function format(kind: FormatKind) {
		if (kind !== "mention") return;
		const next = chips.find((chip) => !instructions.includes(`@${chip.label}`)) ?? chips[0];
		if (!next) return;
		let at = 0;
		while (at < before.length && before[at] === instructions[at]) at++;
		if (instructions[at] !== "@") return;
		instructions = `${instructions.slice(0, at + 1)}${next.label} ${instructions.slice(at + 1)}`;
	}

	// ── @files, /commands and dictation ─────────────────────────────────
	// The workspace's files: a mentioned one is attached, so the new project gets a copy.
	const workspaceFiles = $derived(chatFilesOf(workspace.id, null));
	$effect(() => workspaceFiles.use());
	function mention(path: string) {
		if (attachments.some((item) => item.path === path)) return;
		attachments = [...attachments, { id: `mention-${++attachmentSeq}`, name: path.split("/").pop() || path, path }];
	}
	const commands: ComposerCommand[] = [
		{ name: "attach", summary: "Attach files from this device", run: () => fileInput?.click() },
		{ name: "model", summary: "Choose the agent and model", run: () => (pickerAnchor = document.querySelector<HTMLElement>("[data-dialog='create-spec'] [data-agent-pill]")) },
	];
	const dictation = new Dictation(() => workspace.orgId);
	$effect(() => () => dictation.stop());

	let attachmentSeq = 0;
	function attach(files: File[]) {
		for (const file of files) {
			const id = `a${++attachmentSeq}`;
			attachments = [...attachments, { id, name: file.name || "file", progress: 0 }];
			const set = (patch: Partial<(typeof attachments)[number]>) => (attachments = attachments.map((item) => (item.id === id ? { ...item, ...patch } : item)));
			uploadFile(workspace.id, file, { purpose: "attachments", onProgress: (progress) => set({ progress }) }).then(
				(result) => set({ path: result.path, progress: undefined }),
				(err) => {
					attachments = attachments.filter((item) => item.id !== id);
					session.toast(`${file.name || "The file"} could not be attached. ${(err as Error)?.message ?? ""}`.trim(), "error");
				},
			);
		}
	}

	function filesChosen(event: Event & { currentTarget: HTMLInputElement }) {
		const files = [...(event.currentTarget.files ?? [])];
		event.currentTarget.value = "";
		if (files.length) attach(files);
	}

	const uploading = $derived(attachments.some((item) => !item.path));
	/** Something to work from besides the text: a block, a pinned block or a repository. */
	const hasContext = $derived(chips.length > 0 || session.pinned.length > 0 || repos.some((repo) => repo.checked));
	const empty = $derived(instructions.trim().length === 0);
	/** With no text the person says so: the agent then works out the task from the context alone. */
	let noInstructions = $state(false);
	const canCreate = $derived((!empty || (hasContext && noInstructions)) && !uploading && !creating);
	/** Not started, the project needs no instructions yet: they can come with the first message or in spec.md. */
	const canCreateIdle = $derived(!uploading && !creating);

	// What the chips are, said above them: the selection, or the whole canvas when nothing was selected.
	const total = untrack(() => blocks.length);
	const count = (n: number) => `${n} BLOCK${n === 1 ? "" : "S"}`;
	const chipsLabel = $derived(linked ? "CONTEXT · LINKED FROM THE WORKSPACE" : !whole ? (total === 0 ? "CONTEXT" : "CONTEXT FROM SELECTION") : chips.length === total ? `CONTEXT · WHOLE CANVAS · ${count(total)}` : `CONTEXT · ${chips.length} OF ${count(total)} ON THE CANVAS`);
	/** Blocks that exist only on the other project's canvas: they are copied to the workspace canvas before the new project links them. */
	const local = $derived(chips.filter((chip) => chip.local));

	async function create(start = true) {
		if (start ? !canCreate : !canCreateIdle) return;
		creating = true;
		error = null;
		// A new project links blocks of the workspace canvas. What was made on the other project's canvas goes there first, under the same ids.
		if (from && local.length > 0 && !(await containers.syncBack(from.id, local.map((chip) => chip.id)))) {
			creating = false;
			error = { text: `The blocks made in "${from.title}" could not be copied to the workspace canvas. ${containers.error ?? ""}`.trim(), code: containers.errorCode };
			return;
		}
		const container = await containers.create({
			instructions: instructions.trim(),
			start,
			flow: chosen,
			// A group made in the other project arrives on the workspace canvas without its grouping: what was inside it is named too.
			blockIds: [...new Set(chips.flatMap((chip) => [chip.id, ...(chip.children ?? [])]))],
			...(sheetId && !from ? { sheetId } : {}),
			repos: [...ready].flatMap((repoId) => {
				const mode = modeOf(repoId);
				if (!mode) return [];
				// From a pull request: its own branch. From a branch: a new project branch starting where that one is.
				if (source?.repoId === repoId) return [{ repoId, mode, ...(source.pull ? { pull: source.pull.number } : { base: source.branch }) }];
				return [{ repoId, mode }];
			}),
			attachments: attachments.flatMap((item) => item.path ?? []),
			// Only what was picked here is sent; otherwise the workspace's defaults apply.
			...((choice || effortChoice) && provider ? { provider: provider as NonNullable<ContainerDto["agent"]["provider"]>, model: model || undefined, effort: effort || undefined } : {}),
		});
		creating = false;
		if (container) oncreated(container);
		else error = { text: containers.error ?? "The project could not be created.", code: containers.errorCode };
	}

	function keydown(event: KeyboardEvent) {
		if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
			event.preventDefault();
			void create();
		}
	}
</script>

<Modal width={600} label={title} onclose={() => !creating && onclose()}>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="contents" data-dialog="create-spec" data-flow={chosen} onkeydown={keydown}>
		<DialogHeader {title} description={from ? `Starts a new project from the canvas of "${from.title}", ${what}. "${from.title}" stays as it is.` : `Starts a new project ${what}. Linked blocks stay on the workspace canvas.`} />
		<DialogBody>
			<InstructionsField
				value={instructions}
				placeholder="What should this project do? e.g. Add bulk select to the asset grid using the sketch and BulkActionBar. Keep Undo."
				{attachments}
				oninput={input}
				onformat={format}
				onattach={() => fileInput?.click()}
				onfiles={attach}
				onremoveattachment={(id) => (attachments = attachments.filter((item) => item.id !== id))}
				{commands}
				files={workspaceFiles.paths}
				onmention={mention}
				dictation={{ listening: dictation.listening, supported: dictation.supported, busy: dictation.transcribing, ontoggle: () => dictation.toggle((phrase) => (instructions = appendDictated(instructions, phrase))) }}
			/>
			<div class="flex flex-wrap items-center gap-x-[10px] gap-y-[6px]" data-spec-flow>
				<Segmented label="How the project starts" items={FLOWS} value={chosen} onchange={(value) => (chosen = value as ContainerFlow)} />
				<p class="m-0 min-w-[200px] flex-1 text-[11.5px] leading-[1.45] text-fg-4">
					{direct ? "The agent starts working in the worktrees as soon as the project is set up. No spec." : "The agent writes spec.md for you to review, then you press Work."}
				</p>
			</div>
			<div class="flex flex-col gap-[6px]" data-spec-context={whole ? "canvas" : "selection"} data-spec-from={from?.slug}>
				<!-- A whole canvas can be many blocks: the list scrolls instead of pushing the rest of the dialog away. -->
				<div class={[whole && "max-h-[124px] overflow-auto"]}>
					<SelectionChips
						{chips}
						label={chipsLabel}
						emptyText={linked ? "No blocks are linked into it. The instructions alone will be used." : !whole && total === 0 ? "No blocks selected. Select some on a canvas first, or use the instructions alone." : whole && total > 0 ? "Every block was removed. The instructions alone will be used." : whole ? "The canvas has no blocks yet. The instructions alone will be used." : undefined}
						onremove={(id) => (chips = chips.filter((chip) => chip.id !== id))}
					/>
				</div>
				{#if whole && total > 0}
					<p class="m-0 text-[11.5px] leading-[1.45] text-fg-4">Nothing was selected, so every block on the canvas is linked as context. Remove the ones this task does not need.</p>
				{/if}
				{#if from && !(linked && total === 0)}
					<p class="m-0 text-[11.5px] leading-[1.45] text-fg-4" data-spec-from-note>
						{linked ? `These are the blocks "${from.title}" linked from the workspace.` : `${whole ? "The canvas is" : "The selection is"} from the project "${from.title}".`}
						{#if local.length > 0}
							{local.length === 1 ? "1 block was" : `${local.length} blocks were`} made there and {local.length === 1 ? "is" : "are"} copied to the workspace canvas first, so the new project can link {local.length === 1 ? "it" : "them"}.
						{/if}
					</p>
				{/if}
				{#if session.pinned.length > 0}
					<!-- Pinned on the workspace canvas: every new project gets them, whatever was picked above (the API adds them). -->
					<div class="flex flex-wrap items-center gap-[5px]" data-spec-pinned={session.pinned.length}>
						<span class="font-mono text-[10px] font-medium tracking-[.05em] text-fg-4">ALWAYS INCLUDED · PINNED</span>
						{#each session.pinned as pin (pin.id)}
							<span class="max-w-[200px] truncate rounded-[5px] bg-hover px-[7px] py-[3px] font-mono text-[10.5px] text-fg-3" title="Pinned on the workspace canvas">{pin.label}</span>
						{/each}
					</div>
				{/if}
			</div>
			<WorktreeChecklist
				{repos}
				emptyText={sources.loaded ? "No repositories on this workspace yet. Add one with Repo on the canvas." : "Loading repositories…"}
				ontoggle={toggleRepo}
				onmode={(id, mode) => (pinnedWorktree(id) ? undefined : (picked = { ...picked, [id]: mode }))}
			/>
			{#if source?.pull}
				<p class="m-0 -mt-[4px] text-[11.5px] leading-[1.45] text-fg-4" data-spec-source="pull">The project works on {source.branch}, the branch of pull request #{source.pull.number}: what it pushes updates the pull request.</p>
			{/if}
			{#if empty && hasContext}
				<!-- Required: an empty box is a choice, not a slip. -->
				<label class="flex cursor-pointer items-start gap-[9px] text-[12.5px] leading-[1.45] text-fg-2" data-spec-no-instructions>
					<Checkbox checked={noInstructions} label="No instructions" onchange={(value) => (noInstructions = value)} />
					<span>No instructions — the agent will work from the context only</span>
				</label>
			{/if}
			{#if contextRepos.size > 0}
				<p class="m-0 -mt-[4px] text-[11.5px] leading-[1.45] text-fg-4" data-spec-repos-note>Repositories in the context are checked out into the project. "read-only" gives the agent the code without a branch to change.</p>
			{/if}
			{#if error}
				<Banner tone="red">
					{error.text}
					{#if error.code === "agent_not_connected"}<a href="/account#agents" class="underline hover:text-fg">Connect an agent under Account → Agents</a>{/if}
				</Banner>
			{/if}
		</DialogBody>
		<DialogFooter justify="between">
			<button
				type="button"
				class="flex min-w-0 items-center gap-[6px] rounded-[7px] border border-line-2 bg-transparent px-[9px] py-[6px] font-mono text-[11px] text-fg-3 transition-colors duration-100 hover:bg-white/4 hover:text-fg"
				aria-haspopup="dialog"
				aria-expanded={pickerAnchor !== null}
				data-agent-pill
				onclick={(event) => (pickerAnchor = pickerAnchor ? null : event.currentTarget)}
			>
				<span class="truncate">{agentLabel}</span><span aria-hidden="true">▾</span>
			</button>
			<div class="flex min-w-0 flex-wrap items-center justify-end gap-[8px]">
				<Button variant="ghost" size="sm" disabled={creating} onclick={() => onclose()}>Cancel</Button>
				<Button variant="outline" size="sm" disabled={!canCreateIdle} title="Sets the project up with its worktrees. The agent starts with the first chat message or spec.md edit." onclick={() => void create(false)}><span data-spec-idle>Create without starting</span></Button>
				<Button size="sm" class="!px-[15px]" loading={creating} disabled={!canCreate} onclick={() => void create()}>{direct ? "Work" : "Create project"}</Button>
			</div>
		</DialogFooter>
	</div>
	<input bind:this={fileInput} type="file" multiple hidden tabindex="-1" aria-label="Attach files" onchange={filesChosen} />
</Modal>

{#if pickerAnchor}
	<Popover anchor={pickerAnchor} placement="top-start" width={300} padding={8} maxHeight={360} label="Agent and model" onclose={() => (pickerAnchor = null)}>
		{#if pickerAgents.length}
			<ModelPicker
				agents={pickerAgents}
				agent={provider ?? ""}
				{model}
				{effort}
				efforts={current?.efforts ?? []}
				onselect={(agent, modelId) => {
					choice = { provider: agent, model: modelId };
					pickerAnchor = null;
				}}
				oneffort={(value) => (effortChoice = value)}
				onconnect={() => window.open("/account#agents", "_blank", "noopener")}
			/>
		{:else}
			<p class="m-0 p-[6px] text-[12px] leading-[1.5] text-fg-3">No agents are available. <a href="/account#agents" class="text-accent-text underline">Connect one under Account → Agents.</a></p>
		{/if}
	</Popover>
{/if}
