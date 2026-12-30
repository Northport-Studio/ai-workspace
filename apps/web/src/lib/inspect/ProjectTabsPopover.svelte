<script lang="ts">
	/*
	 * The Project tabs popover of Inspect mode (slot `project.tab`): each tab of the project's row with the mod it is
	 * from and a switch, what a mod's tab needs, + Add a tab, Describe a page… for the AI to make one, and "Save this
	 * layout for" Me / Project / Org. Me hides a tab for me (kept in this browser); Project turns the tab's mod on or off
	 * in this project; Org has no layout store yet and says so. Stateless: `inspect.svelte.ts`, rows from `slots.ts`.
	 */
	import { Icon, Segmented, Toggle } from "@yard/shared/ui";
	import type { LayoutScope } from "./inspect.svelte.ts";
	import type { NeedLine, TabRow } from "./slots.ts";

	interface Props {
		rows: TabRow[];
		scope: LayoutScope;
		loading: boolean;
		error: string | null;
		busy: string | null;
		canEdit: boolean;
		needsOf: (mod: string) => NeedLine[];
		addHref: string;
		describing: string | null;
		onscope: (scope: LayoutScope) => void;
		/** Me: hide or show the tab for me. */
		onhide: (value: string, hidden: boolean) => void;
		/** Project: the tab's mod on or off in this project. */
		onturn: (mod: string, on: boolean) => void;
		ondescribe: (text: string | null) => void;
		onmake: (text: string) => void;
	}
	let { rows, scope, loading, error, busy, canEdit, needsOf, addHref, describing, onscope, onhide, onturn, ondescribe, onmake }: Props = $props();

	const row = "flex min-h-8 items-center gap-2 border-t border-line py-1.5 text-(length:--text-sm)/(--lh)";
	const SCOPES = [
		{ value: "me", label: "Me" },
		{ value: "project", label: "Project" },
		{ value: "org", label: "Org", disabled: true, title: "A layout for the whole org needs a layout store Yard does not have yet" },
	];
	const NOTE: Record<LayoutScope, string> = {
		me: "Switches hide a tab for you, kept in this browser.",
		project: "Switches turn a tab's mod on or off for everyone in this project. Yard's core tabs stay.",
		org: "A layout for the whole org needs a layout store Yard does not have yet.",
	};

	function checked(tab: TabRow): boolean {
		return scope === "me" ? tab.modOn && !tab.hidden : tab.modOn;
	}
	function disabled(tab: TabRow): boolean {
		if (scope === "org") return true;
		if (scope === "me") return !tab.modOn;
		return !canEdit || !tab.mod || busy === tab.mod;
	}
</script>

<div class="flex flex-col text-(length:--text-sm)/(--lh)" data-inspect-popover="project.tabs">
	<div class="flex items-center gap-2">
		<Icon name="folder" size={16} />
		<b class="text-(length:--text-md)/(--lh)">Project tabs</b>
		<span class="ml-auto text-(--text-2)">{rows.length} tabs</span>
	</div>
	<p class="m-0 mb-2 mt-1 text-(--text-2)">slot <code class="font-mono">project.tab</code> · each tab is a page a mod adds</p>

	{#if error}
		<p class={[row, "text-danger"]} role="alert">{error}</p>
	{/if}
	{#each rows as tab (tab.value)}
		{@const needs = tab.added && tab.mod ? needsOf(tab.mod) : []}
		<div class={[row, tab.added && "-mx-1.5 rounded-(--r-2) px-1.5", tab.added && tab.modOn && "bg-(--panel)"]} data-inspect-tab={tab.value}>
			<span class="min-w-0 truncate">{tab.label}</span>
			<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{tab.source}</span>
			<span class="ml-auto flex-none">
				<Toggle checked={checked(tab)} label={`${tab.label} tab`} disabled={disabled(tab)} onchange={(on) => (scope === "me" ? onhide(tab.value, !on) : tab.mod && onturn(tab.mod, on))} />
			</span>
		</div>
		{#if needs.length}
			<div class="-mt-0.5 mb-1.5 rounded-(--r-2) bg-(--panel) px-2 py-1.5 leading-normal" data-inspect-needs>
				<b>Needs</b>
				{#each needs as need, i (need.label)}
					<span class="whitespace-nowrap"><span class={need.ok ? "text-ok" : "text-warn"}>{need.ok ? "✓" : "!"}</span> {need.label}{need.why ? ` ${need.why}` : ""}</span>{i < needs.length - 1 ? " · " : ""}
				{/each}
			</div>
		{/if}
	{/each}
	{#if loading && !rows.some((tab) => tab.mod)}
		<p class={[row, "text-(--text-2)"]}>Loading the mods…</p>
	{/if}

	{#if canEdit}
		<a class={[row, "font-semibold text-fg no-underline hover:bg-(--hover)"]} href={addHref} data-inspect-add>+ Add a tab</a>
		{#if describing === null}
			<button type="button" class={[row, "w-full cursor-pointer border-x-0 border-b-0 bg-transparent text-left text-fg hover:bg-(--hover)"]} onclick={() => ondescribe("")} data-inspect-describe>
				<Icon name="zap" size={14} />Describe a page…<span class="ml-auto text-(--text-2)">AI makes the mod</span>
			</button>
		{:else}
			<form
				class={[row, "flex-col items-stretch"]}
				onsubmit={(event) => {
					event.preventDefault();
					if (describing?.trim()) onmake(describing.trim());
				}}
			>
				<!-- svelte-ignore a11y_autofocus -->
				<input class="h-8 rounded-(--r-2) border border-line bg-bg px-2 text-(length:--text-sm)/(--lh) text-fg" placeholder="A tab that shows…" value={describing} autofocus oninput={(event) => ondescribe(event.currentTarget.value)} aria-label="Describe the page the AI should make" />
				<span class="text-(--text-2)">Enter opens Make a mod with it. The AI makes a draft you review.</span>
			</form>
		{/if}
	{/if}

	<div class={[row, "flex-wrap"]}>
		<span class="text-(--text-2)">Save this layout for</span>
		<Segmented size="sm" role="radio" label="Save this layout for" class="ml-auto" items={SCOPES} value={scope} onchange={(value) => onscope(value as LayoutScope)} />
	</div>
	<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-inspect-scope-note>{NOTE[scope]}</p>
</div>
