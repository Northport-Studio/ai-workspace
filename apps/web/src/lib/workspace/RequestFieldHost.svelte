<script lang="ts">
	/*
	 * The request field with what it needs from the page: the model picker hanging from its button, dictation into its
	 * text, and "Edit context" opening the picker. Home and the board both mount it over a `RequestDraft`.
	 */
	import { Icon, ModelPicker, Popover, ProjectBranchChoice, RequestField, type RequestKind } from "@yard/shared/ui";
	import { branchTags } from "#lib/canvas/repo-branch-tags.ts";
	import { appendDictated, Dictation } from "#lib/chat/dictation.svelte.ts";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import ContextPickerDialog from "./ContextPickerDialog.svelte";
	import type { RequestDraft } from "./request.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		draft: RequestDraft;
		layout: "cards" | "bar";
		placeholder: string;
		autofocus?: boolean;
		/** The kinds offered; all of them when left out. */
		kinds?: RequestKind[];
		onclose?: () => void;
		/** After a request was sent, with what it asked for. */
		onsent?: (kind: RequestKind) => void;
	}

	let { session, draft, layout, placeholder, autofocus = false, kinds, onclose, onsent }: Props = $props();

	const agent = $derived(draft.agent);
	const dictation = new Dictation(() => session.workspace?.orgId ?? null);
	$effect(() => () => dictation.stop());
	let picking = $state(false);
	// The mounted repositories say which ones a request only reads.
	const sources = $derived(sourcesOf(session.workspace!.id));
	$effect(() => sources.use());
	const choices = $derived(draft.branchChoices);
	// A repository chip's popover goes when the kind no longer makes a project, or the chip goes.
	$effect(() => {
		const open = choices.open;
		if (open && !draft.chips.some((chip) => chip.branch?.open)) choices.open = null;
	});

	async function submit() {
		const kind = draft.kind;
		if (await draft.submit()) onsent?.(kind);
	}
</script>

<RequestField
	{layout}
	{placeholder}
	{autofocus}
	{kinds}
	value={draft.text}
	chips={draft.chips}
	chipsNote={draft.chipsNote}
	kind={draft.kind}
	attachments={draft.attachments}
	modelLabel={agent.label}
	busy={draft.busy}
	blocked={draft.blocked}
	oninput={(value) => (draft.text = value)}
	onkind={(kind) => (draft.kind = kind)}
	onsubmit={() => void submit()}
	onremovechip={(id) => draft.remove(id)}
	oneditcontext={() => (picking = true)}
	onattach={(files) => draft.attach(files)}
	onremoveattachment={(id) => draft.removeAttachment(id)}
	onpickmodel={(anchor) => (agent.anchor = agent.anchor ? null : anchor)}
	dictation={{ listening: dictation.listening, supported: dictation.supported, busy: dictation.transcribing, ontoggle: () => dictation.toggle((phrase) => (draft.text = appendDictated(draft.text, phrase))) }}
	{onclose}
	onbranch={(id, anchor) => draft.showBranch(id, anchor)}
	branchLine={draft.branchLine}
/>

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

{#if agent.anchor}
	<Popover anchor={agent.anchor} placement="top-start" width={300} padding={8} maxHeight={360} label="Agent and model" onclose={() => (agent.anchor = null)}>
		{#if agent.agents.length}
			<ModelPicker
				agents={agent.agents}
				agent={agent.provider ?? ""}
				model={agent.model}
				effort={agent.effort}
				efforts={agent.current?.efforts ?? []}
				onselect={(provider, model) => {
					agent.choice = { provider, model };
					agent.anchor = null;
				}}
				oneffort={(value) => (agent.effortChoice = value)}
				onconnect={() => window.open("/account#agents", "_blank", "noopener")}
			/>
		{:else}
			<p class="m-0 p-1.5 text-small text-fg-muted">No agents are available. <a href="/account#agents" class="text-accent-text underline">Connect one in your account.</a></p>
		{/if}
	</Popover>
{/if}

{#if picking}
	<ContextPickerDialog {session} title="Context for this request" initial={draft.context} confirm={(count) => `Use ${count} ${count === 1 ? "block" : "blocks"}`} onconfirm={(refs) => ((picking = false), draft.setContext(refs))} onclose={() => (picking = false)} />
{/if}
