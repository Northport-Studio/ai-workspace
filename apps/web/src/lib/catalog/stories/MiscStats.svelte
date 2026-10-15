<script lang="ts">
	import { type AccessColumn, Button, ColumnAccessList, GettingStartedGuide, type GuideGroup, QuickStartRow, StatForm, StatMenu, type StatShowAs } from "@yard/shared/ui";

	let {
		kind = "QuickStartRow",
		rowState = "primary",
		title = "Invite someone",
		action = "Invite",
		disabled = false,
		formState = "normal",
		question = "How much storage does each plan use?",
		showAs = "",
		viewer = false,
		done = 2,
		notice = "",
		open = false,
		canEdit = true,
	}: {
		kind?: string;
		rowState?: string;
		title?: string;
		action?: string;
		disabled?: boolean;
		formState?: string;
		question?: string;
		showAs?: string;
		viewer?: boolean;
		done?: number;
		notice?: string;
		open?: boolean;
		canEdit?: boolean;
	} = $props();

	let note = $state("");
	const say = (text: string) => () => (note = text);
	const noop = () => {};

	const step = (id: string, title: string, text: string, action: string, done = false, primary = false) => ({ id, title, text, done, ...(done ? {} : { action, primary }) });
	const GUIDE: GuideGroup[] = [
		{
			id: "bring",
			title: "Bring things in",
			rows: [
				step("repo", "Connect a repository", "northport/atlas is connected. Agents work in their own branch, never on main.", "Add a repository", true),
				step("context", "Add context", "Your boards hold context. Notes, screenshots, documents and links are what you point an agent at.", "Open Dev", true),
				step("invite", "Invite someone", "Everyone sees the same boards and projects, and can comment and start work.", "Invite", false, true),
			],
		},
		{
			id: "ask",
			title: "Ask for something",
			note: "The same field every time. You choose what comes back.",
			rows: [
				step("work", "Work now", "A fix or a small change. An agent starts at once in its own branch.", "Start a small change"),
				step("spec", "Write a spec", "A larger task. You get a plan to edit before any code is written.", "Plan a task"),
				step("prototype", "Prototype", "Something new. You get screens to review and comment on.", "Mock a screen"),
				step("investigate", "Investigate", "A question about the code. The answer is posted on a board tab, with a chat to go on.", "Ask a question"),
			],
		},
		{
			id: "keep",
			title: "Keep it running",
			rows: [
				step("monitor", "Add a monitor", "A health check, or a flow of API calls, on a schedule.", "Add a check"),
				step("numbers", "Read your numbers", "Stats and charts from your database. Personal fields stay away from the AI.", "Add a source"),
				step("app", "Host an app", "Run what a repository contains on your runner, at an address of its own.", "Add an app"),
			],
		},
	];
	const guideGroups = $derived(viewer ? GUIDE.map((group) => ({ ...group, rows: group.rows.map(({ action: _a, primary: _p, ...row }) => row) })) : GUIDE);

	const SOURCES = [
		{ id: "a", name: "atlas-production" },
		{ id: "b", name: "atlas-staging" },
	];
	let sourceId = $state("a");
	let asked = $state("");
	let shownAs = $state<StatShowAs>("");
	$effect(() => {
		asked = question;
	});
	$effect(() => {
		shownAs = showAs as StatShowAs;
	});

	const COLUMNS: AccessColumn[] = [
		{ name: "name", type: "text", access: "people", detected: "personal" },
		{ name: "email", type: "text", access: "people", detected: "personal" },
		{ name: "plan", type: "text", access: "ai" },
		{ name: "country", type: "text", access: "ai" },
		{ name: "lookup", type: "text", access: "people", note: "Made from what only people read" },
		{ name: "created_at", type: "timestamptz", access: "ai" },
	];
	let columns = $state<AccessColumn[]>(COLUMNS);
	const setAccess = (name: string, access: AccessColumn["access"]) => {
		columns = columns.map((column) => (column.name === name ? { ...column, access } : column));
		note = `${name}: ${access === "ai" ? "AI can read" : "Only people"}`;
	};

	let shown = $state(false);
	$effect(() => {
		shown = open;
	});
	let anchor = $state<HTMLElement | null>(null);
</script>

{#if kind === "QuickStartRow"}
	<ul class="m-0 flex w-full max-w-[740px] list-none flex-col divide-y divide-line rounded-panel border border-line bg-surface p-0">
		{#if rowState === "done"}
			<QuickStartRow step="repo" {title} done>northport/atlas is connected. Agents work in their own branch, never on main.</QuickStartRow>
		{:else}
			<QuickStartRow step="invite" {title} {action} primary={rowState === "primary"} busy={rowState === "busy"} {disabled} onaction={say(`${action}`)}>Everyone sees the same boards and projects, and can comment and start work.</QuickStartRow>
		{/if}
	</ul>
{:else if kind === "GettingStartedGuide"}
	<div class="flex w-full max-w-[776px] flex-col gap-10">
		<GettingStartedGuide name="useyard.app" {done} total={10} groups={guideGroups} notice={notice || undefined} onaction={(id) => (note = `guide: ${id}`)} onhide={viewer ? undefined : say("hide the guide")} />
	</div>
{:else if kind === "ColumnAccessList"}
	<div class="w-[336px] max-w-full rounded-panel border border-line bg-surface px-3 py-1">
		<ColumnAccessList {columns} label="Columns of Newest customers" {disabled} onchange={setAccess} />
	</div>
{:else if kind === "StatMenu"}
	<span bind:this={anchor}><Button variant="secondary" onclick={() => (shown = !shown)}>More for Newest customers</Button></span>
	{#if shown}
		<StatMenu {anchor} title="Newest customers" {columns} {canEdit} onedit={say("edit the query")} onaccess={setAccess} onsettings={say("all tables in Settings")} onclose={() => (shown = false)} />
	{/if}
{:else}
	<div class="w-[366px] max-w-full rounded-panel border border-line bg-surface p-4">
		<StatForm
			heading={formState === "change" ? "Change the question" : undefined}
			sources={formState === "no database" ? [] : SOURCES}
			sourceId={formState === "no database" ? "" : sourceId}
			fixedSource={formState === "change"}
			question={asked}
			showAs={shownAs}
			busy={formState === "busy"}
			error={formState === "refused" ? "Asking needs an agent account. Connect one under Account settings, Agents." : undefined}
			onsource={(id) => (sourceId = id)}
			onquestion={(value) => (asked = value)}
			onshowas={(value) => (shownAs = value)}
			onconnect={say("connect a database")}
			onsubmit={() => (note = `ask: ${asked}`)}
		/>
	</div>
{/if}
{#if note}<p class="m-0 mt-2 font-mono text-small text-fg-muted" data-catalog-event>last: {note}</p>{/if}
