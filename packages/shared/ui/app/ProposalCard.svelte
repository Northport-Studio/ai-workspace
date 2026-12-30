<script lang="ts" module>
	/** Who may do what with the card, as the server says for this viewer. */
	export interface ProposalCardData {
		id: string;
		kind: "project" | "change" | string;
		state: "proposed" | "confirmed" | "cancelled" | "declined" | "applied" | string;
		payload: Record<string, unknown>;
		/** The fields before the last change asked in the thread: shown as a diff. */
		previous: Record<string, unknown> | null;
		askedBy: { id: string; name: string };
		/** A change's project owner: only they approve it. */
		owner: { id: string; name: string } | null;
		mayConfirm: boolean;
		mayDecide: boolean;
		mayUndo: boolean;
		/** Applied by one of the owner's approval rules, not by the owner just now. */
		byRule: boolean;
		/** Once confirmed (or for a change: the project it is for), a live reference to it. */
		project: { id: string; title: string; state: string; branch: string | null; href: string } | null;
	}

	export type ProposalApproveChoice = "once" | "thread" | "project" | "once_per_thread";

	export const APPROVE_CHOICES: { id: ProposalApproveChoice; label: (who: string) => string }[] = [
		{ id: "once", label: () => "Approve this change" },
		{ id: "thread", label: (who) => `Approve ${who}'s changes in this thread` },
		{ id: "project", label: (who) => `Approve all ${who}'s changes to this project` },
		{ id: "once_per_thread", label: (who) => `Ask once per thread for ${who}'s changes` },
	];
</script>

<script lang="ts">
	/*
	 * An agent's proposal in a conversation. A project: its fields, what the last change in the thread did, and Start
	 * project / Edit… / Cancel for the person who asked (nothing is made before Start project); once started, a live
	 * reference with Open and Open beside. A suggested change to someone else's project: only its owner sees Approve (four
	 * choices) and Decline; an applied one keeps Undo for the owner. Stateless: every action goes to the caller.
	 */
	import { untrack } from "svelte";
	import { proposalDiff } from "../../src/conversation-agents.ts";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import TextArea from "../TextArea.svelte";
	import TextField from "../TextField.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuItem from "../controls/MenuItem.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		proposal: ProposalCardData;
		/** While an action runs. */
		busy?: boolean;
		/** What the server said when it refused the last action. */
		error?: string;
		onconfirm?: () => void;
		onsave?: (payload: Record<string, unknown>) => void;
		oncancel?: () => void;
		ondecide?: (decision: "approve" | "decline", choice: ProposalApproveChoice) => void;
		onundo?: () => void;
		onopen?: (href: string) => void;
		onopenbeside?: (href: string) => void;
		/** Opens the Edit fields (for the design system's states). */
		editing?: boolean;
		/** Opens the Approve menu (for the design system's states). */
		approveOpen?: boolean;
	}

	let { proposal, busy = false, error = "", onconfirm, onsave, oncancel, ondecide, onundo, onopen, onopenbeside, editing = $bindable(false), approveOpen = $bindable(false) }: Props = $props();

	const p = $derived(proposal.payload);
	const text = (v: unknown) => (typeof v === "string" ? v : "");
	const list = (v: unknown) => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
	const repos = $derived((Array.isArray(p.repos) ? p.repos : []) as { repo?: string; checkout?: string; branch?: string }[]);
	const diff = $derived(proposalDiff(proposal.previous, proposal.payload).filter((c) => c.field !== "byRule" && c.field !== "containerId"));
	const open = $derived(proposal.state === "proposed");
	const isChange = $derived(proposal.kind === "change");
	const who = $derived(proposal.askedBy.name.split(" ")[0] ?? proposal.askedBy.name);

	const FIELD: Record<string, string> = { title: "Title", description: "Description", repos: "Repository", context: "Context", cycle: "Cycle", task: "Task", reviewers: "Reviewers", agent: "Account", what: "What", summary: "Summary", diff: "Diff" };

	/** The fields the Edit form changes; the rest of the payload rides along. */
	const fresh = () => ({ title: text(p.title), description: text(p.description), branch: repos[0]?.branch ?? "", reviewers: list(p.reviewers).join(", "), summary: text(p.summary) });
	// Opened already (`editing` from outside): the fields start as the proposal is.
	let draft = $state(untrack(fresh)); // ui-state: the Edit form's draft; startEdit refills it and save hands it back
	function startEdit() {
		draft = fresh();
		editing = true;
	}
	function save() {
		const next: Record<string, unknown> = { ...p, title: draft.title.trim() || text(p.title) };
		if (isChange) next.summary = draft.summary;
		else {
			next.description = draft.description;
			next.reviewers = draft.reviewers.split(",").map((s) => s.trim()).filter(Boolean);
			next.repos = repos.map((r, i) => (i === 0 ? { ...r, branch: draft.branch.trim() || undefined } : r));
		}
		editing = false;
		onsave?.(next);
	}

	let approveAnchor = $state<HTMLElement | null>(null);

	const STATE: Record<string, { label: string; tone: string }> = {
		proposed: { label: "Waiting", tone: "text-(--text-2)" },
		confirmed: { label: "Started", tone: "text-ok-text" },
		applied: { label: "Applied", tone: "text-ok-text" },
		cancelled: { label: "Cancelled", tone: "text-(--text-2)" },
		declined: { label: "Declined", tone: "text-(--text-2)" },
	};
	const stateOf = $derived(proposal.state === "cancelled" && p.undone ? { label: "Undone", tone: "text-(--text-2)" } : (STATE[proposal.state] ?? { label: proposal.state, tone: "text-(--text-2)" }));
</script>

{#if (proposal.state === "cancelled" || proposal.state === "declined") && !isChange}
	<p class="flex items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)" data-proposal={proposal.id} data-proposal-state={proposal.state}>
		<Icon name="circle-x" size={13} />Proposal “{text(p.title)}” {proposal.state === "declined" ? "declined" : "cancelled"}
	</p>
{:else}
	<section class="mt-1.5 max-w-[520px] p-card p-3 font-sans" data-proposal={proposal.id} data-proposal-state={proposal.state} aria-label={isChange ? "Suggested change" : "Project proposal"}>
		<header class="flex items-start gap-2">
			<Icon name={isChange ? "pencil" : "layers"} size={16} class="mt-0.5 flex-none text-(--text-2)" />
			<div class="min-w-0 flex-1">
				<p class="text-(length:--text-sm)/(--lh) text-(--text-2)">{isChange ? `Suggested change${proposal.project ? ` to ${proposal.project.title}` : ""}` : "New project"} · {stateOf.label}</p>
				<p class="truncate text-(length:--text-md)/(--lh) font-medium">{text(p.title)}</p>
			</div>
			<span class={cx("flex-none text-(length:--text-sm)/(--lh)", stateOf.tone)}>{stateOf.label}</span>
		</header>

		{#if editing}
			<div class="mt-2 flex flex-col gap-2" data-proposal-edit>
				<TextField label="Title" value={draft.title} oninput={(v) => (draft.title = v)} />
				{#if isChange}
					<TextArea label="Summary" value={draft.summary} rows={3} oninput={(v) => (draft.summary = v)} />
				{:else}
					<TextArea label="Description" value={draft.description} rows={3} oninput={(v) => (draft.description = v)} />
					<TextField label="Branch" mono value={draft.branch} oninput={(v) => (draft.branch = v)} />
					<TextField label="Reviewers" hint="Names, separated by commas" value={draft.reviewers} oninput={(v) => (draft.reviewers = v)} />
				{/if}
				<div class="flex justify-end gap-2">
					<Button variant="ghost" size="sm" onclick={() => (editing = false)}>Cancel</Button>
					<Button variant="primary" size="sm" onclick={save}>Save</Button>
				</div>
			</div>
		{:else}
			<dl class="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-(length:--text-sm)/(--lh)">
				{#if isChange}
					<dt class="text-(--text-2)">What</dt><dd>{text(p.what)}</dd>
					<dt class="text-(--text-2)">Summary</dt><dd class="whitespace-pre-wrap">{text(p.summary)}</dd>
					<dt class="text-(--text-2)">Owner</dt><dd>{proposal.owner?.name ?? "—"} decides</dd>
				{:else}
					{#if text(p.description)}<dt class="text-(--text-2)">Description</dt><dd class="whitespace-pre-wrap">{text(p.description)}</dd>{/if}
					{#each repos as r, i (i)}
						<dt class="text-(--text-2)">{i === 0 ? "Repository" : ""}</dt>
						<dd><span class="font-mono">{r.repo}</span> · {r.checkout === "direct" ? "direct checkout" : "worktree"}{r.branch ? ` · ` : ""}{#if r.branch}<span class="font-mono">{r.branch}</span>{/if}</dd>
					{/each}
					{#if list(p.context).length}<dt class="text-(--text-2)">Context</dt><dd>{list(p.context).join(", ")}</dd>{/if}
					{#if text(p.cycle)}<dt class="text-(--text-2)">Cycle</dt><dd>{text(p.cycle)}</dd>{/if}
					{#if text(p.task)}<dt class="text-(--text-2)">Task</dt><dd>{text(p.task)}</dd>{/if}
					{#if list(p.reviewers).length}<dt class="text-(--text-2)">Reviewers</dt><dd>{list(p.reviewers).join(", ")}</dd>{/if}
					{#if text(p.agent)}<dt class="text-(--text-2)">Account</dt><dd>{text(p.agent)}</dd>{/if}
				{/if}
			</dl>
			{#if isChange && text(p.diff)}
				<pre class="mt-2 max-h-48 overflow-auto rounded bg-(--press) p-2 font-mono text-(length:--text-sm)/(--lh)" data-proposal-patch>{#each text(p.diff).split("\n") as line, i (i)}<span class={cx("block", line.startsWith("+") && "text-ok-text", line.startsWith("-") && "text-danger-text")}>{line}</span>{/each}</pre>
			{/if}
			{#if diff.length}
				<div class="mt-2 rounded bg-(--press) p-2 text-(length:--text-sm)/(--lh)" data-proposal-diff>
					<p class="mb-1 text-(--text-2)">Changed in this thread</p>
					{#each diff as change (change.field)}
						<p><span class="text-(--text-2)">{FIELD[change.field] ?? change.field}:</span> {#if change.before}<del class="text-danger-text">{change.before}</del> → {/if}<ins class="text-ok-text no-underline">{change.after || "(none)"}</ins></p>
					{/each}
				</div>
			{/if}
		{/if}

		{#if proposal.project && (!open || isChange) && proposal.state !== "cancelled"}
			<div class="mt-2 flex items-center gap-2 rounded bg-(--press) px-2 py-1.5 text-(length:--text-sm)/(--lh)" data-proposal-project={proposal.project.id}>
				<Icon name="layers" size={13} class="flex-none text-(--text-2)" />
				<span class="min-w-0 flex-1 truncate"><span class="font-medium">{proposal.project.title}</span> · {proposal.project.state}{#if proposal.project.branch} · <span class="font-mono">{proposal.project.branch}</span>{/if}</span>
				<Button variant="ghost" size="xs" onclick={() => onopen?.(proposal.project!.href)}>Open</Button>
				<Button variant="ghost" size="xs" onclick={() => onopenbeside?.(proposal.project!.href)}>Open beside</Button>
			</div>
		{/if}

		{#if proposal.state === "applied"}
			<p class="mt-2 text-(length:--text-sm)/(--lh) text-(--text-2)">{proposal.byRule ? `Applied by your rule for ${who}'s changes.` : "Applied by the owner."} It is in the project's history.</p>
		{/if}
		{#if error}<p class="mt-2 text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{error}</p>{/if}

		{#if !editing && (proposal.mayConfirm || proposal.mayDecide || proposal.mayUndo)}
			<footer class="mt-3 flex flex-wrap items-center gap-2">
				{#if proposal.mayConfirm}
					<Button variant="primary" size="sm" disabled={busy} onclick={() => onconfirm?.()}>Start project</Button>
					<Button variant="secondary" size="sm" disabled={busy} onclick={startEdit}>Edit…</Button>
					<Button variant="ghost" size="sm" disabled={busy} onclick={() => oncancel?.()}>Cancel</Button>
				{/if}
				{#if proposal.mayDecide}
					<span bind:this={approveAnchor} class="inline-flex">
						<Button variant="primary" size="sm" disabled={busy} haspopup="menu" expanded={approveOpen} onclick={() => (approveOpen = !approveOpen)}>Approve<Icon name="chevron-down" size={14} /></Button>
					</span>
					<Button variant="ghost" size="sm" disabled={busy} onclick={() => ondecide?.("decline", "once")}>Decline</Button>
				{/if}
				{#if proposal.mayUndo}
					<Button variant="secondary" size="sm" disabled={busy} onclick={() => onundo?.()}><Icon name="undo-2" size={14} />Undo</Button>
				{/if}
			</footer>
		{/if}
	</section>
	{#if approveOpen && approveAnchor}
		<Menu anchor={approveAnchor} placement="bottom-start" width={300} label="Approve" onclose={() => (approveOpen = false)}>
			{#each APPROVE_CHOICES as choice (choice.id)}
				<MenuItem onselect={() => ((approveOpen = false), ondecide?.("approve", choice.id))}>{choice.label(who)}</MenuItem>
			{/each}
		</Menu>
	{/if}
{/if}
