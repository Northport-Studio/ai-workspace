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
		Composer,
		DialogBody,
		DialogFooter,
		DialogHeader,
		Icon,
		Modal,
		ModelPicker,
		Popover,
		Segmented,
		SelectionChips,
		TextField,
		WorktreeChecklist,
		ProjectBranchChoice,
		type ComposerAttachment,
		type ComposerCommand,
		type PickerAgent,
		type WorktreeMode,
		type WorktreeRepo,
	} from "@yard/shared/ui";
	import { appendDictated, Dictation } from "#lib/chat/dictation.svelte.ts";
	import { chatFilesOf } from "#lib/chat/file-links.svelte.ts";
	import type { ProjectSource } from "#lib/canvas/repo-refs.ts";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import { BranchChoices } from "./branch-choice.svelte.ts";
	import { AgentAccountsState, pickerModels } from "#lib/state/agent-accounts.svelte.ts";
	import type { ContainerDto } from "#lib/state/containers.svelte.ts";
	import type { ContainerFlow, SpecRequest, WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { uploadFile } from "#lib/uploads.ts";
	import ContextPickerDialog from "#lib/workspace/ContextPickerDialog.svelte";
	import type { ContextRef } from "#lib/workspace/request.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		/** The blocks that were selected when "Create spec" was pressed, or that an agent's spec card named. None when nothing was selected: the pinned blocks still go in. */
		blocks: SpecRequest["blocks"];
		/** The agent's spec card this was opened from: the API records the project on it. */
		fromChat?: SpecRequest["fromChat"];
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
		/**
		 * "Write spec" on a spec block: the project is made from that block. Its text is the spec and `blocks` are the
		 * blocks it is connected to, so nothing is asked but the repositories and the model, with their defaults filled in.
		 */
		specBlock?: SpecRequest["specBlock"];
		/** "Start work" on a selection: one line of instructions; the context, the repositories and the model are filled in and folded away. */
		brief?: boolean;
		/** What the context is called when nothing was selected and it did not come from a chat: "Context for this feedback". */
		contextLabel?: string;
		/** "Just create the branch": no instructions are asked, and the project is set up without its agent starting. */
		idle?: boolean;
	}

	let { session, blocks, fromChat, from = null, sheetId = null, linked = false, flow = "spec", initialInstructions, initialRepos, initialAttachments, source, specBlock, brief = false, contextLabel, idle = false, oncreated, onclose }: Props = $props();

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
	const title = $derived(idle ? "Create branch" : direct ? "Start work" : "Write spec");
	/** The short forms fold the context and the repositories away until "Change what it uses" is pressed. */
	const short = $derived(brief && !specBlock);
	let details = $state(false);
	const what = $derived(direct ? "with its own worktrees, and starts working right away" : "with its own worktrees and spec.md");
	let chips = $state.raw(untrack(() => blocks));
	/** Blocks added with "Edit context", from any board and tab. */
	let added = $state.raw<ContextRef[]>([]);
	let picking = $state(false);
	/** The picker adds workspace blocks: not offered on a spec block (its links are the context) or from another project's canvas. */
	const canPick = $derived(!specBlock && !from);
	const shown = $derived([...chips, ...added.map((ref) => ({ id: ref.id, label: ref.title }))]);
	/** Repositories ticked, with the mode chosen for each. */
	let picked = $state.raw<Record<string, WorktreeMode>>({});
	let attachments = $state.raw<(ComposerAttachment & { path?: string })[]>(untrack(() => (initialAttachments ?? []).map((path, i) => ({ id: `p${i}`, name: path.split("/").pop() || path, path }))));
	let fileInput = $state<HTMLInputElement>();
	let creating = $state(false);
	let error = $state<{ text: string; code: string | null } | null>(null);

	// Mounted repositories, shared with the code views and kept fresh while a clone finishes.
	const sources = $derived(sourcesOf(workspace.id));
	$effect(() => sources.use());

	/** Repositories of pinned blocks: every new project gets them (the API adds them), so they show checked and locked. */
	const pinnedRepos = $derived(session.pinned.flatMap((pin) => (pin.repoId ? [pin.repoId] : [])));
	/** Repositories the context names (repo and code blocks): the project always checks them out, as a worktree unless switched to read-only. */
	const contextRepos = $derived(new Set([...chips, ...added].flatMap((chip) => (chip.repoId ? [chip.repoId] : [])).concat(pinnedRepos)));
	/** A pull request is worked on in a worktree on its own branch: never read-only. */
	const pinnedWorktree = (id: string) => !!source?.pull && source.repoId === id;
	/** Repositories marked read-only in the workspace: the project only ever reads them. */
	const readOnlyRepos = $derived(new Set(sources.repos.filter((mounted) => mounted.readOnly).map((mounted) => mounted.repo.id)));
	const modeOf = (id: string): WorktreeMode | undefined => {
		if (pinnedWorktree(id)) return "worktree";
		const mode = picked[id] ?? (contextRepos.has(id) || source?.repoId === id ? "worktree" : undefined);
		return mode && readOnlyRepos.has(id) ? "readonly" : mode;
	};
	/** Where the source repository's worktree starts, said next to it: a pull request's own branch. A branch picked on the repo block is the branch choice below the row. */
	const sourceNote = $derived(source?.pull ? `PR #${source.pull.number}, on ${source.branch}` : undefined);
	/** Which branch each worktree works on: a new one from the workspace's (the default), a new one from another, or an existing one. */
	const branchChoices = untrack(() => new BranchChoices(() => session.workspace!.id));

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
				// A pull request's branch is fixed: no choice to make.
				branch: source?.pull && source.repoId === mounted.repo.id ? undefined : branchChoices.label(mounted.repo.id, mounted.branch),
				note: mounted.status === "cloning" ? "still cloning…" : mounted.status === "error" ? "clone failed" : source?.repoId === mounted.repo.id && sourceNote ? sourceNote : pinnedRepos.includes(mounted.repo.id) && ![...chips, ...added].some((chip) => chip.repoId === mounted.repo.id) ? "pinned" : contextRepos.has(mounted.repo.id) ? "from context" : undefined,
			}))
			// The ones the context brings come first.
			.sort((a, b) => Number(contextRepos.has(b.id)) - Number(contextRepos.has(a.id))),
	);
	/** The name of a project made from a branch with nothing written: the pull request, the source's branch, or the one other branch picked. */
	const branchTitle = $derived.by(() => {
		if (source) return (source.pull ? source.pull.title : source.branch).slice(0, 80);
		const picked = repos.flatMap((repo) => {
			const choice = branchChoices.of(repo.id);
			return repo.checked && repo.mode === "worktree" && !repo.disabled && choice.kind !== "new" && choice.branch ? [choice.branch] : [];
		});
		return picked.length === 1 ? picked[0]!.slice(0, 80) : undefined;
	});
	/** How many repositories get a worktree, so a branch of their own. */
	const worktrees = $derived(repos.filter((repo) => repo.checked && repo.mode === "worktree" && !repo.disabled).length);
	const ready = $derived(new Set(sources.repos.filter((mounted) => mounted.status === "ready").map((mounted) => mounted.repo.id)));

	// The repositories a spec action named are ticked once, when the mounted list is first known.
	let seeded = false;
	$effect(() => {
		if (seeded || !sources.loaded) return;
		seeded = true;
		const wanted = untrack(() => initialRepos ?? []);
		const found = sources.repos.filter((mounted) => wanted.includes(mounted.repo.slug));
		if (found.length) untrack(() => (picked = { ...picked, ...Object.fromEntries(found.map((mounted) => [mounted.repo.id, "worktree" as const])) }));
		// "New project from this" on a branch of the repo block: the project works on that branch as it is. The branch the
		// workspace reads cannot be checked out twice: a new branch starts from it instead.
		const from = untrack(() => source);
		const mounted = from && !from.pull ? sources.repos.find((entry) => entry.repo.id === from.repoId) : undefined;
		if (from && mounted) untrack(() => branchChoices.set(from.repoId, from.branch === mounted.branch ? { kind: "new" } : { kind: "existing", branch: from.branch }));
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
			.map((agent) => ({ id: agent.provider, label: agent.name, connected: !!agents.activeFor(agent.provider, workspace.id), models: pickerModels(agent) })),
	);
	const agentLabel = $derived(
		!agents.loaded
			? "Agent…"
			: current
				? [current.name, current.models.find((m) => m.id === model && m.id)?.name, current.efforts.includes(effort) ? effort : ""].filter(Boolean).join(", ")
				: "No agent connected",
	);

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
	const hasContext = $derived(shown.length > 0 || session.pinned.length > 0 || repos.some((repo) => repo.checked));
	const empty = $derived(instructions.trim().length === 0);
	/** With no text the person says so: the agent then works out the task from the context alone. */
	let noInstructions = $state(false);
	// A project made from a spec block has its task in the spec; one started from a selection may go from the selection alone.
	/** A worktree whose branch choice still needs its branch (New branch from…, Work on existing branch…). */
	const branchMissing = $derived(branchChoices.unfinished.some((repoId) => modeOf(repoId) === "worktree" && ready.has(repoId)));
	const canCreate = $derived((!empty || !!specBlock || (hasContext && (noInstructions || short))) && !uploading && !creating && !branchMissing);
	/** Not started, the project needs no instructions yet: they can come with the first message or in spec.md. Empty, it is an empty project. */
	const canCreateIdle = $derived(!uploading && !creating && !branchMissing);

	// What the chips are, said above them: the selection, the blocks the agent's proposal named, or (nothing selected) the pinned blocks alone.
	const total = untrack(() => blocks.length);
	const pinnedOnly = $derived(!linked && !fromChat && total === 0 && added.length === 0);
	const chipsLabel = $derived(linked ? "Context linked from the workspace" : fromChat ? "Context from the agent's proposal" : pinnedOnly ? "Context: pinned blocks only" : total === 0 ? (contextLabel ?? "Context") : "Context from the selection");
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
			// Nothing written and nothing started: the project is called after the branch it was made from, not "New project".
			...(!start && empty && !specBlock && branchTitle ? { title: branchTitle } : {}),
			start,
			flow: chosen,
			// A group made in the other project arrives on the workspace canvas without its grouping: what was inside it is named too.
			blockIds: [...new Set(chips.flatMap((chip) => [chip.id, ...(chip.children ?? [])]))],
			...(sheetId && !from ? { sheetId } : {}),
			...(added.length ? { blocks: added.map((ref) => ({ sheetId: ref.sheetId, blockId: ref.id })) } : {}),
			...(specBlock ? { specBlockId: specBlock.id } : {}),
			repos: [...ready].flatMap((repoId): NonNullable<Parameters<typeof containers.create>[0]["repos"]> => {
				const mode = modeOf(repoId);
				if (!mode) return [];
				// From a pull request: its own branch. Otherwise the branch chosen on the row: a new one (from the workspace's
				// branch, or from another), or an existing one worked on as it is.
				if (source?.pull && source.repoId === repoId) return [{ repoId, mode, pull: source.pull.number }];
				return [{ repoId, mode, ...(mode === "worktree" ? branchChoices.body(repoId) : {}) }];
			}),
			attachments: attachments.flatMap((item) => item.path ?? []),
			...(fromChat ? { fromChat } : {}),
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

<Modal width={short && !details ? 520 : 600} label={title} onclose={() => !creating && onclose()}>
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="contents" data-dialog="create-spec" data-flow={chosen} data-spec-mode={specBlock ? "block" : short ? "brief" : "full"} onkeydown={keydown}>
		<DialogHeader
			{title}
			description={idle
				? "Makes a project with a branch of its own in each repository below, ready to work in. No agent starts: give it a task later in the project's chat or spec.md."
				: specBlock
				? direct
					? `Makes a project from the spec "${specBlock.title}" and starts working from it right away.`
					: `Makes a project from the spec "${specBlock.title}". Its agent completes the spec (the plan, the criteria that are missing), then waits for you.`
				: short
					? "Makes a project from what you selected and starts working right away, without a spec."
					: from
						? `Starts a new project from the canvas of "${from.title}", ${what}. "${from.title}" stays as it is.`
						: `Starts a new project ${what}. Linked blocks stay on the workspace canvas.`}
		/>
		<DialogBody>
			{#if short}
				<!-- One line is all that is asked: the selection is the context. -->
				<div data-spec-brief>
					<TextField label="What should be done?" value={instructions} placeholder="One line, e.g. Add bulk select to the asset grid. Leave empty to work from the selection alone." autofocus oninput={(value) => (instructions = value)} onenter={() => void create()} />
				</div>
				<div class="flex flex-wrap items-center gap-x-[10px] gap-y-[6px] text-small text-fg-muted" data-spec-summary>
					<span class="min-w-[200px] flex-1">
						Uses {chips.length === 1 ? "the selected block" : `the ${chips.length} selected blocks`}{session.pinned.length ? ` and ${session.pinned.length} pinned` : ""}.
						{repos.filter((repo) => repo.checked).length ? `Worktrees: ${repos.filter((repo) => repo.checked && repo.mode === "worktree").map((repo) => repo.name).join(", ") || "none"}.` : "No repository."}
					</span>
					<Button variant="ghost" size="sm" onclick={() => (details = !details)}><span data-spec-details>{details ? "Hide the details" : "Change what it uses"}</span></Button>
				</div>
			{/if}
			{#if !short && !specBlock && !idle}
			<!-- The chat's composer: attach, dictate, @files and /commands; its send button creates the project. The agent is picked in the footer. -->
			<div data-spec-instructions>
				<Composer
					autofocus
					rows={4}
					maxHeight={260}
					value={instructions}
					placeholder="What should this project do? e.g. Add bulk select to the asset grid using the sketch and BulkActionBar. Keep Undo."
					working={false}
					sendLabel={direct ? "Start work" : "Create"}
					{attachments}
					oninput={(value) => (instructions = value)}
					onsend={() => void create()}
					onstop={() => {}}
					onattach={attach}
					onremoveattachment={(id) => (attachments = attachments.filter((item) => item.id !== id))}
					{commands}
					files={workspaceFiles.paths}
					onmention={mention}
					dictation={{ listening: dictation.listening, supported: dictation.supported, busy: dictation.transcribing, ontoggle: () => dictation.toggle((phrase) => (instructions = appendDictated(instructions, phrase))) }}
				/>
			</div>
			<div class="flex flex-wrap items-center gap-x-[10px] gap-y-[6px]" data-spec-flow>
				<Segmented label="How the project starts" items={FLOWS} value={chosen} onchange={(value) => (chosen = value as ContainerFlow)} />
				<p class="m-0 min-w-[200px] flex-1 text-small text-fg-muted">
					{direct ? "The agent starts working in the worktrees as soon as the project is set up. No spec." : "The agent writes spec.md for you to review, then you press Start work."}
				</p>
			</div>
			{/if}
			{#if !short || details}
			<div class="flex flex-col gap-[6px]" data-spec-context={fromChat ? "proposal" : pinnedOnly ? "pinned" : "selection"} data-spec-from={from?.slug}>
				<SelectionChips
					chips={shown}
					label={specBlock ? "Context: the blocks linked to the spec" : chipsLabel}
					emptyText={specBlock
						? "No blocks are linked to the spec. Pinned blocks and the spec itself will be used."
						: linked
						? "No blocks are linked into it. The instructions alone will be used."
						: pinnedOnly
							? canPick
								? "Nothing was selected, so only the pinned blocks are used. Add blocks with Edit context."
								: "Nothing was selected, so only the pinned blocks are used. Select blocks on the canvas to add more."
							: total === 0
								? "No blocks named. Pinned blocks and the instructions will be used."
								: "Every block was removed. Pinned blocks and the instructions will be used."}
					onremove={specBlock ? undefined : (id) => ((chips = chips.filter((chip) => chip.id !== id)), (added = added.filter((ref) => ref.id !== id)))}
				/>
				{#if canPick}
					<div data-spec-edit-context><Button variant="secondary" size="sm" disabled={creating} onclick={() => (picking = true)}>Edit context</Button></div>
				{/if}
				{#if from && total > 0}
					<p class="m-0 text-small text-fg-muted" data-spec-from-note>
						{linked ? `These are the blocks "${from.title}" linked from the workspace.` : `The selection is from the project "${from.title}".`}
						{#if local.length > 0}
							{local.length === 1 ? "1 block was" : `${local.length} blocks were`} made there and {local.length === 1 ? "is" : "are"} copied to the workspace canvas first, so the new project can link {local.length === 1 ? "it" : "them"}.
						{/if}
					</p>
				{/if}
				{#if session.pinned.length > 0}
					<!-- Pinned on the workspace canvas: every new project gets them, whatever was picked above (the API adds them). -->
					<div class="flex flex-wrap items-center gap-[5px]" data-spec-pinned={session.pinned.length}>
						<span class="text-small font-medium text-fg-muted">Always included (pinned)</span>
						{#each session.pinned as pin (pin.id)}
							<span class="max-w-[200px] truncate rounded-control bg-surface-hover px-[7px] py-[3px] text-small text-fg-muted" title="Pinned on the workspace canvas">{pin.label}</span>
						{/each}
					</div>
				{/if}
			</div>
			<WorktreeChecklist
				{repos}
				emptyText={sources.loaded ? "No repositories on this workspace yet. Add one with Repo on the canvas." : "Loading repositories…"}
				ontoggle={toggleRepo}
				onmode={(id, mode) => (pinnedWorktree(id) ? undefined : (picked = { ...picked, [id]: mode }))}
				onbranch={(id, anchor) => branchChoices.show(id, anchor)}
			/>
			{#if branchMissing}
				<p class="m-0 -mt-[4px] text-small text-warn-text" data-spec-branch-missing>Pick the branch for {repos.filter((repo) => branchChoices.unfinished.includes(repo.id) && repo.checked && repo.mode === "worktree").map((repo) => repo.name).join(", ")}, or go back to a new branch.</p>
			{/if}
			{#if source?.pull}
				<p class="m-0 -mt-[4px] text-small text-fg-muted" data-spec-source="pull">The project works on {source.branch}, the branch of pull request #{source.pull.number}: what it pushes updates the pull request.</p>
			{/if}
			{/if}
			{#if empty && hasContext && !short && !specBlock && !idle}
				<!-- Required: an empty box is a choice, not a slip. -->
				<label class="flex cursor-pointer items-start gap-[9px] text-small text-fg" data-spec-no-instructions>
					<Checkbox checked={noInstructions} label="No instructions" onchange={(value) => (noInstructions = value)} />
					<span>No instructions: the agent will work from the context only</span>
				</label>
			{/if}
			{#if contextRepos.size > 0 && (!short || details)}
				<p class="m-0 -mt-[4px] text-small text-fg-muted" data-spec-repos-note>Repositories in the context are checked out into the project. "read-only" gives the agent the code without a branch to change.</p>
			{/if}
			{#if error}
				<Banner tone="red">
					{error.text}
					{#if error.code === "agent_not_connected"}<a href="/account#agents" class="underline hover:text-fg">Connect an agent in your account</a>{/if}
				</Banner>
			{/if}
		</DialogBody>
		<DialogFooter justify="between">
			<button
				type="button"
				class="flex h-8 min-w-0 items-center gap-[6px] rounded-control border border-line-strong bg-transparent px-[9px] text-small text-fg-muted transition-colors duration-100 hover:bg-surface-hover hover:text-fg"
				aria-haspopup="dialog"
				aria-expanded={pickerAnchor !== null}
				data-agent-pill
				onclick={(event) => (pickerAnchor = pickerAnchor ? null : event.currentTarget)}
			>
				<span class="truncate">{agentLabel}</span><Icon name="chevron-down" size={16} />
			</button>
			<div class="flex min-w-0 flex-wrap items-center justify-end gap-[8px]">
				<Button variant="ghost" size="sm" disabled={creating} onclick={() => onclose()}>Cancel</Button>
				{#if idle}
					<Button variant="primary" size="sm" class="!px-[15px]" loading={creating} disabled={!canCreateIdle || worktrees === 0} onclick={() => void create(false)}><span data-spec-idle>{worktrees > 1 ? "Create branches" : "Create branch"}</span></Button>
				{:else}
				{#if !short && !specBlock}
					<Button variant="secondary" size="sm" disabled={!canCreateIdle} title={empty ? "Sets an empty project up with its worktrees, without instructions or a spec. Its agent starts with the first chat message or spec.md edit." : "Sets the project up with its worktrees. The agent starts with the first chat message or spec.md edit."} onclick={() => void create(false)}><span data-spec-idle>{empty ? "Create empty project" : "Create without starting"}</span></Button>
				{/if}
				<Button variant="primary" size="sm" class="!px-[15px]" loading={creating} disabled={!canCreate} onclick={() => void create()}>{direct ? "Start work" : specBlock ? "Write spec" : "Create project"}</Button>
				{/if}
			</div>
		</DialogFooter>
	</div>
	<input bind:this={fileInput} type="file" multiple hidden tabindex="-1" aria-label="Attach files" onchange={filesChosen} />
</Modal>

{#if picking}
	<ContextPickerDialog
		{session}
		title="Context for this project"
		description="Select the blocks the agent should read, from any board. Your pinned blocks are in by default."
		initial={added}
		taken={chips.map((chip) => chip.id)}
		takenLabel="In context"
		confirm={(count) => (count === 1 ? "Use 1 block" : `Use ${count} blocks`)}
		onconfirm={(refs) => ((picking = false), (added = refs))}
		onclose={() => (picking = false)}
	/>
{/if}

{#if branchChoices.open}
	{@const open = branchChoices.open}
	{@const mounted = sources.repos.find((entry) => entry.repo.id === open.repoId)}
	{@const chosenBranch = branchChoices.of(open.repoId)}
	{@const list = branchChoices.list(open.repoId)}
	<Popover anchor={open.anchor} placement="bottom-start" width={360} padding={0} maxHeight={480} label="Branch in {mounted?.repo.fullName ?? 'the repository'}" onclose={() => (branchChoices.open = null)}>
		<ProjectBranchChoice
			defaultBranch={mounted?.branch ?? "main"}
			kind={chosenBranch.kind}
			branch={chosenBranch.kind === "new" ? "" : chosenBranch.branch}
			branches={branchChoices.matching(open.repoId)}
			details={list.details}
			loading={list.loading}
			error={list.error}
			query={branchChoices.query}
			onquery={(value) => (branchChoices.query = value)}
			onkind={(kind) => {
				branchChoices.setKind(open.repoId, kind);
				if (kind === "new") branchChoices.open = null;
			}}
			onpick={(name) => branchChoices.pick(open.repoId, name)}
		/>
	</Popover>
{/if}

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
			<p class="m-0 p-[6px] text-small text-fg-muted">No agents are available. <a href="/account#agents" class="text-accent-text underline">Connect one in your account.</a></p>
		{/if}
	</Popover>
{/if}
