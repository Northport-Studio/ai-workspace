<script lang="ts">
	/*
	 * A goal's page. The header: its name (a picker of the workspace's goals), where it stands ("3 of 9 done", Stalled,
	 * Done), Pause or Resume (kept on a phone; when Resume is off, the reason in plain words beside it), the goal's agent
	 * and the menu; under it how long it ran, what it spent, its last progress and when it is done. Then what it was given
	 * (Context), the band of a stalled, met or budget-paused goal, and its views: Board, Goal doc, How it runs. Budget (in
	 * the menu on a phone) sets, raises or clears what it may spend; at the budget the band offers Raise and Stop here.
	 * Its menu closes and deletes it with the sidebar's confirm (`navBulkConfirm`), then goes Home.
	 */
	import { goto } from "$app/navigation";

	import { Banner, Button, ConfirmDialog, GoalBudgetForm, Icon, IconButton, Menu, MenuDivider, MenuItem, Picker, Popover, Status, Tabs, workRefOfItem, type DragItem, type WorkRef } from "@yard/shared/ui";
	import { entityOfRef } from "#lib/workspace/context-ref.ts";
	import type { GoalDto } from "#lib/state/goals.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { errorText } from "#lib/format/nav.ts";
	import ContextDialog from "#lib/workspace/ContextDialog.svelte";
	import { navBulkConfirm } from "#lib/workspace/nav-bulk.svelte.ts";
	import { GoalBoardSystem } from "./board.svelte.ts";
	import GoalBoard from "./GoalBoard.svelte";
	import GoalContextRow from "./GoalContextRow.svelte";
	import GoalDoc from "./GoalDoc.svelte";
	import GoalSettings from "./GoalSettings.svelte";
	import { withContext } from "./goal-context.ts";
	import { alsoRunning, budgetError, budgetLabel, budgetText, GOAL_TAB_ICON, GOAL_TAB_LABEL, GOAL_TABS, goalControl, goalCost, goalFacts, goalHref, goalNotice, goalProgress, metText, parseBudget, stallText, type GoalTab } from "./goal-page.ts";

	interface Props {
		session: WorkspaceSession;
		goal: GoalDto;
		tab: GoalTab;
		/** `/<org>/w/<workspace>`. */
		base: string;
		/** The goal's agent, beside the page. */
		chatOpen: boolean;
		onchat: (open: boolean) => void;
		phone: boolean;
	}

	let { session, goal, tab, base, chatOpen, onchat, phone }: Props = $props();

	const canEdit = $derived(session.canEdit && session.workspace?.role !== "viewer");
	const goals = $derived(session.goals!);
	const others = $derived(alsoRunning(goals.items, goal.id));
	const notice = $derived(goalNotice(goal));
	const pickerItems = $derived(goals.items.map((g) => ({ value: g.id, label: g.title, icon: "target" as const })));

	// svelte-ignore state_referenced_locally
	const board = new GoalBoardSystem(session, () => goal, () => onchat(true), () => void goto(goalHref(base, goal.id, "settings")));
	board.follow();

	const progress = $derived(goalProgress(goal, board.now));
	const facts = $derived(goalFacts(goal, board.now));
	const control = $derived(canEdit ? goalControl(goal, board.now, session.runnerOnline) : null);
	const stall = $derived(stallText(goal, board.now));
	const met = $derived(metText(goal));
	/** Its projects not done yet, by title: what waits while the budget holds it. */
	const notDone = $derived([...(board.board?.columns.working ?? []), ...(board.board?.columns.nextUp ?? [])].flatMap((card) => (card.kind === "project" ? [card.title] : [])));
	const budget = $derived(budgetText(goal, notDone));

	/** The Budget popover: where it opens from, and the amount as typed. */
	let budgetAnchor = $state<HTMLElement | null>(null);
	let budgetDraft = $state("");
	let moreButton = $state<HTMLElement | null>(null);
	const budgetDraftError = $derived(budgetDraft.trim() ? budgetError(budgetDraft, goal.usage.costUsd) : null);

	function openBudget(anchor: HTMLElement | null) {
		budgetDraft = goal.budgetCents == null ? "" : String(goal.budgetCents / 100);
		budgetAnchor = anchor;
	}

	const saveBudget = (cents: number | null, id: "budget-save" | "budget-clear" | "budget-raise") =>
		act(id, async () => {
			const raised = goal.state === "paused" && goal.pausedReason === "budget" && cents !== null;
			await goals.setBudget(goal.id, cents);
			budgetAnchor = null;
			session.toast(cents === null ? "The goal has no budget now" : raised ? `Budget raised to ${budgetLabel(cents)}; the goal goes on` : `Budget set to ${budgetLabel(cents)}`);
		});

	let busy = $state<string | null>(null);
	let menuAnchor = $state<HTMLElement | null>(null);
	let adding = $state(false);
	/** The close or the delete waiting on its confirm. */
	let confirming = $state<"close" | "delete" | null>(null);
	const ask = $derived(confirming ? navBulkConfirm(confirming, "goals", [{ title: goal.title || "Untitled goal" }]) : null);

	async function act(id: string, run: () => Promise<unknown>) {
		if (busy) return;
		busy = id;
		try {
			await run();
		} catch (err) {
			session.toast(errorText(err), "error");
		} finally {
			busy = null;
		}
	}

	const setWorking = (on: boolean) => act("switch", () => (on ? goals.resume(goal.id) : goals.pause(goal.id)));
	const saveContext = (context: GoalDto["context"] | null) => (context ? act("context", () => goals.update(goal.id, { context })) : undefined);

	/** What was dropped or picked, as the things it names. */
	const entitiesOf = (refs: WorkRef[]) => refs.flatMap((ref) => entityOfRef(ref) ?? []);

	function giveDropped(items: DragItem[]) {
		const given = entitiesOf(items.flatMap((item) => workRefOfItem(item) ?? []));
		if (!given.length) return session.toast("Only things of this workspace can be given to a goal.", "error");
		void saveContext(withContext(goal.context, given));
	}

	/** Shows a card of the board: the board's tab, the card's column on a phone, the card in view. */
	async function showCard(id: string | null, column: "forYou" | "done") {
		if (tab !== "board") await goto(goalHref(base, goal.id));
		board.phoneColumn = column;
		requestAnimationFrame(() => {
			const target = document.querySelector<HTMLElement>(id ? `[data-board-card='${CSS.escape(id)}']` : `[data-board-column='${column}']`);
			target?.scrollIntoView({ block: "center", behavior: "smooth" });
			target?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
		});
	}
</script>

<div class="relative flex min-h-0 min-w-0 flex-1 flex-col" data-goal-page={goal.id} data-goal-state={goal.state}>
	<header class="flex min-w-0 flex-none flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-6 py-2 max-md:px-4 max-sm:px-3" data-goal-header>
		<!-- Below 1280px (a tablet, a phone) the title has a row of its own, and what follows shares the row under it. -->
		<h1 class="m-0 flex min-w-0 max-w-full items-center text-h2 font-bold max-xl:basis-full">
			<Picker items={pickerItems} value={goal.id} label="Goal" search={pickerItems.length > 8} width={320} onchange={(value) => void goto(goalHref(base, value))}>
				{#snippet trigger({ toggle })}
					<button type="button" class="inline-flex min-h-10 min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-control border-none bg-transparent px-0 text-left text-h2 font-bold text-fg hover:bg-surface-hover" aria-haspopup="listbox" aria-label="Switch goal: {goal.title}" data-tip="Switch goal" data-goal-picker onclick={toggle}>
						<span class="min-w-0 truncate" data-goal-title>{goal.title}</span><Icon name="chevron-down" size={16} class="flex-none text-fg-muted" />
					</button>
				{/snippet}
			</Picker>
		</h1>
		<div class="flex min-w-0 flex-1 flex-wrap items-center gap-2">
			<span class="text-small text-fg-muted max-sm:hidden">Goal</span>
			<span data-goal-progress><Status variant="plain" label={progress.label} tone={progress.tone} icon={progress.icon} /></span>
			<span class="flex-1"></span>
			{#if control}
				{#if control.off}<span class={["whitespace-nowrap text-small text-fg-muted", goal.pausedReason === "budget" && "max-sm:hidden"]} aria-hidden="true" data-goal-control-why>{control.off.short}</span>{/if}
				<span data-goal-switch={control.id === "pause" ? "on" : "off"} data-goal-control={control.id}>
					<Button size="md" disabled={!!control.off} loading={busy === "switch"} title={control.off?.why} label={control.off ? `${control.label}: ${control.off.why}` : undefined} onclick={() => void setWorking(control.id === "resume")}>
						{#if control.off}<Icon name="lock" size={16} />{/if}{control.label}
					</Button>
				</span>
			{/if}
			{#if canEdit && !goal.closedAt}
				<span class="max-sm:hidden" data-goal-budget-button><Button variant="secondary" size="md" pressed={!!budgetAnchor} onclick={(event) => (budgetAnchor ? (budgetAnchor = null) : openBudget(event.currentTarget as HTMLElement))}>Budget</Button></span>
			{/if}
			<span class="max-sm:hidden" data-goal-chat-toggle><Button variant="secondary" size="md" pressed={chatOpen} onclick={() => onchat(!chatOpen)}><Icon name="chat" size={16} />Goal agent</Button></span>
			<span class="flex flex-none" bind:this={moreButton}><IconButton label="More goal actions" variant="outline" size={phone ? 44 : 36} haspopup="menu" expanded={!!menuAnchor} onclick={(event) => (menuAnchor = menuAnchor ? null : (event.currentTarget as HTMLElement))}><Icon name="dots" size={20} /></IconButton></span>
		</div>
		<dl class="m-0 flex basis-full flex-wrap gap-x-4 gap-y-1 text-small text-fg-muted" aria-label="How the goal runs" data-goal-facts>
			{#each facts as fact (fact.key)}
				<!-- Done when is a sentence: at most two lines, the whole of it in the tooltip and on the Goal doc tab. -->
				{#if fact.key === "done-when"}
					<div class="flex min-w-0 max-w-full items-baseline gap-1" data-goal-fact={fact.key}><dt class="flex-none whitespace-nowrap">{fact.label}</dt><dd class="m-0 min-w-0 line-clamp-2 break-words font-bold text-fg" data-tip={fact.value}>{fact.value}</dd></div>
				{:else}
					<div class="flex min-w-0 max-w-full items-baseline gap-1" data-goal-fact={fact.key}><dt class="flex-none whitespace-nowrap">{fact.label}</dt><dd class="m-0 min-w-0 truncate font-bold text-fg">{fact.value}</dd></div>
				{/if}
			{/each}
			{#if others.length}<div class="flex min-w-0 max-w-full items-baseline gap-1" data-goal-also><dt>Also running</dt><dd class="m-0 min-w-0 truncate text-fg">{others.join(", ")}</dd></div>{/if}
		</dl>
	</header>

	<GoalContextRow items={goal.context} canEdit={canEdit && !goal.closedAt} {phone} onremove={(index) => void saveContext(goal.context.filter((_, at) => at !== index))} onadd={() => (adding = true)} ondrop={giveDropped} />

	{#if !session.runnerOnline}
		<div class="flex-none px-6 pt-3 max-md:px-4 max-sm:px-3" data-goal-offline><Banner tone="info">The runner is offline. This is the goal as it was last known; it carries on when the runner is back.</Banner></div>
	{/if}
	{#if stall}
		<div class="flex-none px-6 pt-3 max-md:px-4 max-sm:px-3" data-goal-stalled>
			{#snippet goDecide()}<Button size="sm" onclick={() => void showCard(board.urgentCard, "forYou")}>Go to the decision</Button>{/snippet}
			{#if phone}
				<Banner tone="amber"><b>{stall.lead}</b> {stall.text}<span class="mt-2 flex">{@render goDecide()}</span></Banner>
			{:else}
				<Banner tone="amber" action={goDecide}><b>{stall.lead}</b> {stall.text}</Banner>
			{/if}
		</div>
	{/if}
	{#if budget}
		<div class="flex flex-none flex-col gap-3 px-6 pt-3 max-md:px-4 max-sm:px-3" data-goal-budget-reached>
			<Banner tone="amber"><b>{budget.lead}</b> {budget.text}</Banner>
			{#if canEdit}
				<div class="flex flex-wrap items-center gap-2">
					<span data-goal-budget-raise><Button variant="primary" size="md" loading={busy === "budget-raise"} onclick={() => void saveBudget(budget!.raiseTo, "budget-raise")}>Raise to {budgetLabel(budget.raiseTo)}</Button></span>
					<span data-goal-budget-stop><Button size="md" onclick={() => (confirming = "close")}>Stop here</Button></span>
				</div>
			{/if}
		</div>
	{/if}
	{#if met}
		<div class="flex flex-none flex-col gap-3 px-6 pt-3 max-md:px-4 max-sm:px-3" data-goal-met>
			<div class="flex items-start gap-3 rounded-panel border border-ok bg-ok-bg px-4 py-3 text-small text-fg" role="status">
				<Icon name="check-circle" size={16} class="mt-0.5 flex-none text-ok-text" />
				<span><b>{met.lead}</b> {met.text}</span>
			</div>
			<div class="flex flex-wrap items-center gap-2">
				<Button size="md" onclick={() => void showCard(null, "done")}>See what shipped</Button>
				{#if canEdit}<Button variant="ghost" size="md" onclick={() => (confirming = "close")}>Archive the goal</Button>{/if}
			</div>
		</div>
	{/if}
	{#if notice && canEdit}
		<div class="flex flex-none flex-wrap items-center gap-3 px-6 pt-3 max-md:px-4 max-sm:px-3" data-goal-notice={notice.action?.id ?? "info"}>
			<span class="min-w-[200px] flex-1 text-small text-fg">{notice.text}</span>
			{#if notice.action}<Button variant="secondary" size="sm" loading={busy === notice.action.id} onclick={() => act(notice!.action!.id, () => (notice!.action!.id === "retry" ? goals.retry(goal.id) : goals.decideAll(goal.id)))}>{notice.action.label}</Button>{/if}
		</div>
	{/if}

	<Tabs variant="underline" label="Goal views" class="flex-none px-6 pt-2 max-md:px-4 max-sm:px-3" value={tab} items={GOAL_TABS.map((id) => ({ value: id, label: GOAL_TAB_LABEL[id], icon: GOAL_TAB_ICON[id] }))} onchange={(value) => void goto(goalHref(base, goal.id, value as GoalTab))} />
	<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-goal-panel={tab}>
		{#if tab === "doc"}
			<GoalDoc {session} {goal} {canEdit} {board} />
		{:else if tab === "settings"}
			<GoalSettings {session} {goal} {base} {canEdit} />
		{:else}
			<GoalBoard {board} {canEdit} {phone} online={session.runnerOnline} />
		{/if}
	</div>
</div>

{#if menuAnchor}
	<Menu anchor={menuAnchor} placement="bottom-end" label="Goal" onclose={() => (menuAnchor = null)}>
		{#if phone}
			<MenuItem onselect={() => onchat(!chatOpen)}>{chatOpen ? "Hide the goal agent" : "Goal agent"}</MenuItem>
			<MenuDivider />
		{/if}
		{#if canEdit}
			{#if phone && !goal.closedAt}
				<MenuItem onselect={() => openBudget(moreButton)}>Budget…</MenuItem>
			{/if}
			<MenuItem onselect={() => (confirming = "close")}>Close goal</MenuItem>
			<MenuDivider />
			<MenuItem tone="danger" onselect={() => (confirming = "delete")}>Delete…</MenuItem>
		{:else}
			<MenuItem onselect={() => goto(goalHref(base, goal.id, "settings"))}>How it runs</MenuItem>
		{/if}
	</Menu>
{/if}

{#if budgetAnchor}
	<Popover anchor={budgetAnchor} placement="bottom-end" width={phone ? 300 : 320} label="Budget" onclose={() => (budgetAnchor = null)}>
		<GoalBudgetForm
			value={budgetDraft}
			spent={goalCost(goal.usage.costUsd)}
			current={goal.budgetCents == null ? null : budgetLabel(goal.budgetCents)}
			error={budgetDraftError}
			busy={busy === "budget-save" ? "save" : busy === "budget-clear" ? "clear" : null}
			onchange={(value) => (budgetDraft = value)}
			onsave={() => {
				const cents = parseBudget(budgetDraft);
				if (cents !== null && !budgetDraftError) void saveBudget(cents, "budget-save");
			}}
			onclear={() => void saveBudget(null, "budget-clear")}
		/>
	</Popover>
{/if}

{#if adding}
	<ContextDialog
		{session}
		title="Context for this goal"
		description="Pick what the goal's agents should read. It stays where it is; the goal reads it live."
		initial={[]}
		confirm={(count) => (count === 1 ? "Add 1 item" : `Add ${count} items`)}
		busy={busy === "context"}
		onconfirm={(refs) => {
			adding = false;
			void saveContext(withContext(goal.context, entitiesOf(refs)));
		}}
		onclose={() => (adding = false)}
	/>
{/if}

{#if confirming && ask}
	<ConfirmDialog
		title={ask.title}
		body={ask.body}
		confirmLabel={ask.confirmLabel}
		tone="danger"
		busy={busy === confirming}
		onconfirm={() => {
			const id = confirming;
			if (!id) return;
			void act(id, async () => {
				await (id === "close" ? goals.close(goal.id) : goals.delete(goal.id));
				confirming = null;
				session.toast(id === "close" ? "Closed 1 goal" : "Deleted 1 goal");
				await goto(base);
			});
		}}
		oncancel={() => (confirming = null)}
	/>
{/if}
