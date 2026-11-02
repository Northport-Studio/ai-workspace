<script lang="ts">
	/*
	 * A goal's page: the goal picker with what else runs, Agents work on this, and its Board, Doc and Settings. Its menu
	 * closes and deletes it with the sidebar's confirm (`navBulkConfirm`), then goes Home.
	 */
	import { goto } from "$app/navigation";
	import { Banner, Button, ConfirmDialog, Icon, IconButton, Menu, MenuDivider, MenuItem, Picker, Tabs, Toggle } from "@yard/shared/ui";
	import type { GoalDto } from "#lib/state/goals.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { errorText } from "#lib/format/nav.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { navBulkConfirm } from "#lib/workspace/nav-bulk.svelte.ts";
	import { GoalBoardSystem } from "./board.svelte.ts";
	import GoalBoard from "./GoalBoard.svelte";
	import GoalDoc from "./GoalDoc.svelte";
	import GoalSettings from "./GoalSettings.svelte";
	import { alsoRunning, GOAL_TAB_LABEL, GOAL_TABS, goalHref, goalNotice, type GoalTab } from "./goal-page.ts";

	interface Props {
		session: WorkspaceSession;
		goal: GoalDto;
		tab: GoalTab;
		/** `/<org>/w/<workspace>`. */
		base: string;
		/** The goal's agent, beside the page. */
		chatOpen: boolean;
		onchat: (open: boolean) => void;
	}

	let { session, goal, tab, base, chatOpen, onchat }: Props = $props();

	const canEdit = $derived(session.canEdit && session.workspace?.role !== "viewer");
	const paused = $derived(goal.state === "paused");
	const goals = $derived(session.goals!);
	const others = $derived(alsoRunning(goals.items, goal.id));
	const notice = $derived(goalNotice(goal));
	const pickerItems = $derived(goals.items.map((g) => ({ value: g.id, label: g.title, icon: "target" as const })));

	// svelte-ignore state_referenced_locally
	const board = new GoalBoardSystem(session, () => goal, () => onchat(true), () => void goto(goalHref(base, goal.id, "settings")));
	board.follow();

	let busy = $state<string | null>(null);
	let menuAnchor = $state<HTMLElement | null>(null);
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
</script>

<div class="relative flex min-h-0 min-w-0 flex-1 flex-col" data-goal-page={goal.id} data-goal-state={goal.state}>
	<header class="flex min-w-0 flex-none flex-wrap items-center gap-x-3 gap-y-2 px-4 pb-1 pt-3" data-goal-header>
		<Picker items={pickerItems} value={goal.id} label="Goal" search={pickerItems.length > 8} width={320} onchange={(value) => void goto(goalHref(base, value))}>
			{#snippet trigger({ toggle })}
				<button type="button" class="inline-flex h-9 min-w-0 max-w-[420px] items-center gap-2 rounded-control border border-line-strong bg-surface px-3 text-small font-medium text-fg hover:bg-surface-hover max-sm:h-11" aria-haspopup="listbox" data-goal-picker onclick={toggle}>
					<Icon name="target" size={16} class="flex-none" /><span class="min-w-0 truncate" data-goal-title>{goal.title}</span><Icon name="chevron-down" size={14} class="flex-none" />
				</button>
			{/snippet}
		</Picker>
		{#if others.length}<span class="min-w-0 flex-1 basis-[160px] text-small text-fg-muted" data-goal-also>Also running: {others.join(", ")}</span>{:else}<span class="flex-1"></span>{/if}
		<div class="flex flex-none items-center gap-2">
			{#if canEdit && !goal.closedAt}
				<span class="text-small text-fg" id="goal-agents-work">Agents work on this</span>
				<span data-goal-switch={paused ? "off" : "on"}><Toggle label="Agents work on this" checked={!paused} disabled={busy === "switch" || (paused && !session.runnerOnline)} onchange={setWorking} /></span>
			{/if}
			<span data-goal-chat-toggle><Button variant={chatOpen ? "secondary" : "ghost"} size="sm" onclick={() => onchat(!chatOpen)}><Icon name="chat" size={16} />Goal agent</Button></span>
			<span class="flex flex-none"><IconButton label="More" variant="outline" size={viewport.phone ? 44 : 32} onclick={(event) => (menuAnchor = menuAnchor ? null : (event.currentTarget as HTMLElement))}><Icon name="dots" size={20} /></IconButton></span>
		</div>
	</header>
	<Tabs variant="underline" label="Goal" class="flex-none px-4" value={tab} items={GOAL_TABS.map((id) => ({ value: id, label: GOAL_TAB_LABEL[id], icon: id === "board" ? ("table" as const) : id === "doc" ? ("file-text" as const) : ("sliders" as const) }))} onchange={(value) => void goto(goalHref(base, goal.id, value as GoalTab))} />
	{#if !session.runnerOnline}
		<div class="flex-none px-4 pt-3" data-goal-offline><Banner tone="info">The runner is offline. This is the goal as it was last known; it carries on when the runner is back.</Banner></div>
	{/if}
	{#if notice && canEdit}
		<div class="flex flex-none flex-wrap items-center gap-3 px-4 pt-3" data-goal-notice={notice.action?.id ?? "info"}>
			<span class="min-w-[200px] flex-1 text-small text-fg">{notice.text}</span>
			{#if notice.action}<Button variant="secondary" size="sm" loading={busy === notice.action.id} onclick={() => act(notice!.action!.id, () => (notice!.action!.id === "retry" ? goals.retry(goal.id) : goals.decideAll(goal.id)))}>{notice.action.label}</Button>{/if}
		</div>
	{/if}
	<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-goal-panel={tab}>
		{#if tab === "doc"}
			<GoalDoc {session} {goal} {canEdit} {board} />
		{:else if tab === "settings"}
			<GoalSettings {session} {goal} {base} {canEdit} />
		{:else}
			<GoalBoard {board} {canEdit} online={session.runnerOnline} />
		{/if}
	</div>
</div>

{#if menuAnchor}
	<Menu anchor={menuAnchor} placement="bottom-end" label="Goal" onclose={() => (menuAnchor = null)}>
		{#if canEdit}
			<MenuItem onselect={() => (confirming = "close")}>Close goal</MenuItem>
			<MenuDivider />
			<MenuItem tone="danger" onselect={() => (confirming = "delete")}>Delete…</MenuItem>
		{:else}
			<MenuItem onselect={() => goto(goalHref(base, goal.id, "settings"))}>Settings</MenuItem>
		{/if}
	</Menu>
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
