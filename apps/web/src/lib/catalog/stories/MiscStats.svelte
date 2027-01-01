<script lang="ts">
	import { type AccessColumn, Button, ColumnAccessList, StatForm, StatMenu, type StatShowAs } from "@yard/shared/ui";

	let {
		kind = "ColumnAccessList",
		disabled = false,
		formState = "normal",
		question = "How much storage does each plan use?",
		showAs = "",
		open = false,
		canEdit = true,
	}: {
		kind?: string;
		disabled?: boolean;
		formState?: string;
		question?: string;
		showAs?: string;
		open?: boolean;
		canEdit?: boolean;
	} = $props();

	let note = $state("");
	const say = (text: string) => () => (note = text);
	const noop = () => {};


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

{#if kind === "ColumnAccessList"}
	<div class="w-[336px] max-w-full rounded-(--r-3) border border-line bg-(--panel) px-3 py-1">
		<ColumnAccessList {columns} label="Columns of Newest customers" {disabled} onchange={setAccess} />
	</div>
{:else if kind === "StatMenu"}
	<span bind:this={anchor}><Button variant="secondary" onclick={() => (shown = !shown)}>More for Newest customers</Button></span>
	{#if shown}
		<StatMenu {anchor} title="Newest customers" {columns} {canEdit} onedit={say("edit the query")} onaccess={setAccess} onsettings={say("all tables in Settings")} onclose={() => (shown = false)} />
	{/if}
{:else}
	<div class="w-[366px] max-w-full rounded-(--r-3) border border-line bg-(--panel) p-4">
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
{#if note}<p class="m-0 mt-2 font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" data-catalog-event>last: {note}</p>{/if}
