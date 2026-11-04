<script lang="ts">
	/*
	 * A goal's page (`<base>/g/<goal id>`, `?tab=` for Doc or Settings): its Board, Doc and Settings, with the goal's agent
	 * beside it when asked for. The goal is read in full and kept live while the page is open.
	 */
	import { onDestroy, untrack } from "svelte";
	import { page } from "$app/state";
	import { Button, Spinner } from "@yard/shared/ui";
	import GoalPage from "#lib/goals/GoalPage.svelte";
	import { chatPill, GOAL_TABS, type GoalTab } from "#lib/goals/goal-page.ts";
	import PageWithChat from "#lib/workspace/PageWithChat.svelte";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const goalId = $derived(page.params.goal ?? "");

	let tried = $state(false);
	$effect(() => {
		const id = goalId;
		const goals = session.goals;
		if (!id || !goals) return;
		tried = false;
		const release = untrack(() => goals.watch(id));
		void untrack(() => goals.read(id)).finally(() => (tried = true));
		return release;
	});

	const goal = $derived(session.goals?.full[goalId] ?? null);
	const asked = $derived(page.url.searchParams.get("tab"));
	const tab = $derived<GoalTab>(asked && (GOAL_TABS as readonly string[]).includes(asked) ? (asked as GoalTab) : "board");

	// The goal's agent is the chat beside the page.
	$effect(() => {
		const current = goal;
		if (current) untrack(() => session.openGoalChat(current.id, current.chatId, current.title));
	});
	onDestroy(() => {
		if (session.blockLog?.kind === "goal") session.closeBlockLog();
	});

	const pill = $derived(goal ? chatPill(goal) : undefined);
	/** The goal's agent beside the page: the board is the page, the chat is there when asked for. */
	let chatOpen = $state(false);
</script>

<svelte:head><title>{goal?.title ?? "Goal"}</title></svelte:head>

{#if goal}
	{#key goal.id}<GoalPage {session} phone={viewport.phone} {goal} {tab} {base} {chatOpen} onchat={(open) => (chatOpen = open)} />{/key}
	{#if chatOpen}
		<PageWithChat {session} title="Goal agent" status={pill ? { label: pill.label, tone: pill.tone } : undefined} placeholder="Tell the goal agent what you think: it plans around it">{""}</PageWithChat>
	{/if}
{:else if tried && !session.goals?.full[goalId]}
	<div class="grid h-full place-items-center p-6">
		<div class="flex max-w-[380px] flex-col items-center gap-3 text-center" data-goal-state="missing">
			<h1 class="m-0 text-h3 font-semibold">Goal not found</h1>
			<p class="m-0 text-small text-fg-muted">This goal does not exist, or you cannot open it.</p>
			<Button variant="secondary" size="sm" href={base}>Back to the workspace</Button>
		</div>
	</div>
{:else}
	<div class="grid h-full place-items-center"><Spinner size={16} /></div>
{/if}
