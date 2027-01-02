<!--
	The automations table (A57, round 3): at All projects grouped by project (`.p-tgroup`: the project's dot, name,
	folder and count), each automation with its title and its `.flow` folder, what triggers it and when it runs next,
	how its last run went, and who owns it; a row's actions run it now and pause or resume it, a draft's review it and
	turn it on, and a right-click opens all of them. What is in an automation's way (a broken flow.yaml, a secret with
	no value, a failed run) is said under its name. ↑↓ move the selection.
	Stateless: the page passes `AutomationsState`'s groups.
-->
<script lang="ts">
	import type { AutomationSummary } from "@yard/shared/contract";
	import { timeAgo } from "@yard/shared";
	import { goto } from "$app/navigation";
	import { Avatar, EmptyState, Icon, Menu, MenuDivider, MenuItem, Skeleton, type IconName } from "@yard/shared/ui";
	import { contextMenuAt, type MenuPoint } from "@yard/shared/ui/controls/context-menu.ts";
	import { timeUntil } from "./health.ts";
	import { standing, triggerIcon, triggerText, type AutomationGroup } from "./automations.svelte.ts";

	interface Props {
		groups: readonly AutomationGroup[];
		/** Group heads show; false in one project or when not grouped. */
		grouped?: boolean;
		/** A group's project: name, folder key and dot hue. */
		project?: (id: string | null) => { name: string; key: string; hue: number | null };
		/** Who owns it, and whether that is an agent; null when nobody does. */
		/** `person`: whose initials the avatar has, where `name` is a word for them ("You"). */
		owner?: (id: string | null) => { name: string; person?: string; agent: boolean } | null;
		selected?: string | null;
		loading?: boolean;
		error?: string | null;
		busy?: string | null;
		/** The list is narrowed by a filter or the search. */
		filtered?: boolean;
		now?: number;
		onselect?: (id: string) => void;
		onrun?: (a: AutomationSummary) => void;
		ontoggle?: (a: AutomationSummary, enabled: boolean) => void;
		onclear?: () => void;
		/** The row's right-click menu: its editor, the item it was made in, its link, Delete. Each shows when given. */
		editHref?: (a: AutomationSummary) => string;
		itemHref?: (a: AutomationSummary) => string | null;
		oncopylink?: (a: AutomationSummary) => void;
		onremove?: (a: AutomationSummary) => void;
		/** A phone (A66): the name and the actions, with the trigger and last run under the name. */
		compact?: boolean;
	}

	let { groups, grouped = false, project, owner, selected = null, loading = false, error = null, busy = null, filtered = false, now = Date.now(), onselect, onrun, ontoggle, onclear, editHref, itemHref, oncopylink, onremove, compact = false }: Props = $props();

	// ui-state: the row a right-click (or the menu key) opened the menu on, and where
	let menu = $state<{ a: AutomationSummary; el: HTMLElement; point: MenuPoint | null } | null>(null);

	function openMenu(e: MouseEvent, a: AutomationSummary) {
		const at = contextMenuAt(e);
		if (at) menu = { a, el: e.currentTarget as HTMLElement, point: at.point ?? null };
	}
	function pick(run: ((a: AutomationSummary) => void) | undefined) {
		const a = menu?.a;
		menu = null;
		if (a) run?.(a);
	}
	const TONE = { danger: "p-t-danger", warning: "p-t-warning", quiet: "p-c3" } as const;

	const all = $derived(groups.flatMap((g) => g.automations));
	const cols = $derived(compact ? 2 : 5);

	/** Its folder without the `.flow`, and the `.flow` on its own. */
	function pathOf(a: AutomationSummary): { dir: string; ext: string } {
		const p = a.path.replace(/\/flow\.yaml$/, "");
		return p.endsWith(".flow") ? { dir: p.slice(0, -5), ext: ".flow" } : { dir: p, ext: "" };
	}

	/** The trigger's second line: when it next runs, or how it starts. */
	function whenText(a: AutomationSummary): string {
		if (!a.enabled) return a.draft ? "once it is on" : "paused";
		const next = timeUntil(a.nextRunAt, now);
		if (next) return `next ${next}`;
		const t = a.triggers[0]?.type ?? "manual";
		return t === "webhook" ? "on call" : t === "manual" ? "when asked" : t === "ping" ? "on ping" : "on event";
	}

	/** The last run's look, from its health. */
	function lastOf(a: AutomationSummary): { icon: IconName; tone: string; text: string } {
		if (!a.lastRunAt) return { icon: "circle-dashed", tone: "p-c3", text: "Never run" };
		const at = timeAgo(a.lastRunAt, { now });
		if (a.health === "down") return { icon: "circle-x", tone: "p-t-danger", text: at };
		if (a.health === "degraded") return { icon: "triangle-alert", tone: "p-t-warning", text: at };
		if (a.health === "up") return { icon: "circle-check", tone: "p-t-success", text: at };
		return { icon: "circle-check", tone: "p-c3", text: at };
	}

	function key(e: KeyboardEvent) {
		if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
		e.preventDefault();
		const at = all.findIndex((a) => a.id === selected);
		const next = all[Math.min(all.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)))];
		if (next) onselect?.(next.id);
	}
</script>

{#if error}
	<div class="p-alert danger" role="alert"><div class="p-alert-title">The automations could not be read</div><div>{error}</div></div>
{:else if loading && !all.length}
	<div class="pad">{#each [88, 72, 80] as width (width)}<Skeleton width="{width}%" height="32px" />{/each}</div>
{:else if !all.length}
	<EmptyState title={filtered ? "No automation matches" : "No automations yet"} icon="workflow">
		{#if filtered}
			Clear the filters to see every automation.
			{#if onclear}<button type="button" class="p-btn sm ghost" onclick={onclear}>Clear filters</button>{/if}
		{:else}
			An automation runs steps on a schedule, on a webhook, on an event or from a button. Describe one below and an agent drafts it.
		{/if}
	</EmptyState>
{:else}
	<div class="p-card">
		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
		<table class="p-table tall" data-selectable tabindex="0" aria-label="Automations" onkeydown={key} data-automations-list>
			{#if compact}
				<colgroup><col /><col style="width:112px" /></colgroup>
			{:else}
				<colgroup><col /><col style="width:20%" /><col style="width:16%" /><col style="width:15%" /><col style="width:148px" /></colgroup>
				<thead>
					<tr><th>Automation<span class="p-c3 p-th-note">· folder in the project's .yard</span></th><th>Trigger</th><th>Last run</th><th>Owner</th><th><span class="p-sr-only">Actions</span></th></tr>
				</thead>
			{/if}
			<tbody>
				{#each groups as g (g.project ?? "")}
					{#if grouped}
						{@const p = project?.(g.project)}
						<tr class="p-tgroup" data-automation-group={g.project ?? "org"}>
							<td colspan={cols}>
								<div class="p-pgroup">
									<span class="p-pdot {g.project ? `p-hue${p?.hue ?? 1}` : 'all'}" aria-hidden="true"></span>{p?.name ?? "Org-wide"}<span class="p-pgroup-key p-mono">{p?.key ?? ""}/</span><span class="p-count">{g.automations.length}</span>
								</div>
							</td>
						</tr>
					{/if}
					{#each g.automations as a (a.id)}
						{@const path = pathOf(a)}
						{@const last = lastOf(a)}
						{@const who = owner?.(a.ownerId) ?? null}
						{@const why = standing(a)}
						<tr class:is-selected={a.id === selected} class:is-context={menu?.a.id === a.id} aria-selected={a.id === selected} onclick={() => onselect?.(a.id)} oncontextmenu={(e) => openMenu(e, a)} data-automation-row={a.id}>
							<td>
								<div class="p-cellstack">
									<span class="p-int-name">
										<span class="p-ell">{a.title}</span>
										{#if a.draft}<span class="p-badge outline">Draft · off</span>{:else if !a.indexed}<span class="p-badge outline" title="Not moved to the new engine yet">Old</span>{/if}
										{#if a.button?.palette}<span class="p-c3" title="Has a button in ⌘K"><Icon name="command" size="sm" /></span>{/if}
									</span>
									{#if why}
										<span class="p-ell {TONE[why.tone]}" title={why.text} data-automation-why>{why.text}</span>
									{:else}
										<span class="p-auto-path p-ell" title={a.path}>{path.dir}<span class="p-ext">{path.ext}</span></span>
									{/if}
									{#if compact}
										<span class="p-c3 sub"><Icon name={triggerIcon(a)} size="sm" /> {triggerText(a)} · {whenText(a)}</span>
										<span class="p-c3 sub"><span class={last.tone}><Icon name={last.icon} size="sm" /></span> {last.text}{#if who} · {who.name}{/if}</span>
									{/if}
								</div>
							</td>
							{#if !compact}
								<td>
									<div class="p-cellstack">
										<span class="p-trig"><Icon name={triggerIcon(a)} size="sm" /><span class="p-ell">{triggerText(a)}</span></span>
										<span>{whenText(a)}</span>
									</div>
								</td>
								<td><span class="p-trig"><span class="ic {last.tone}"><Icon name={last.icon} size="sm" /></span><span class="p-ell">{last.text}</span></span></td>
								<td>
									{#if who}
										<span class="p-owner"><Avatar name={who.person ?? who.name} size={20} square={who.agent} />{who.name}</span>
									{:else}
										<span class="p-c3">—</span>
									{/if}
								</td>
							{/if}
							<td class="r">
								<span class="acts">
									{#if a.draft}
										{#if !compact}<button type="button" class="p-btn sm ghost" onclick={(e) => (e.stopPropagation(), onselect?.(a.id))} data-automation-review>Review</button>{/if}
										<button type="button" class="p-btn sm" disabled={busy === a.id || !!a.problems.length || !a.steps.length} title={a.problems.length ? "Its flow.yaml has a problem to fix first" : a.steps.length ? undefined : "Nothing is in it yet"} onclick={(e) => (e.stopPropagation(), ontoggle?.(a, true))} data-automation-turn-on>Turn on</button>
									{:else}
									<button type="button" class="p-ib xs" aria-label="Run {a.title} now" title="Run now" disabled={busy === a.id || !a.indexed} onclick={(e) => (e.stopPropagation(), onrun?.(a))} data-automation-run><Icon name="play" size="sm" /></button>
									<button type="button" class="p-ib xs" aria-label="{a.enabled ? 'Pause' : 'Resume'} {a.title}" title={a.enabled ? "Pause" : "Resume"} disabled={busy === a.id || !a.indexed} onclick={(e) => (e.stopPropagation(), ontoggle?.(a, !a.enabled))} data-automation-toggle><Icon name={a.enabled ? "circle-pause" : "circle-play"} size="sm" /></button>
									{/if}
								</span>
							</td>
						</tr>
					{/each}
				{/each}
			</tbody>
		</table>
	</div>
{/if}

{#if menu}
	{@const a = menu.a}
	{@const item = itemHref?.(a)}
	<Menu anchor={menu.el} point={menu.point} label="Actions for {a.title}" class="p-ctx" onclose={() => (menu = null)} data={{ "data-automation-menu": a.id }}>
		{#if onrun && !a.draft}<MenuItem icon="play" disabled={!a.indexed} onselect={() => pick(onrun)}>{a.inputs.length ? "Run now…" : "Run now"}</MenuItem>{/if}
		{#if ontoggle}<MenuItem icon={a.enabled ? "circle-pause" : "circle-play"} disabled={!a.indexed || (a.draft && (!!a.problems.length || !a.steps.length))} onselect={() => pick((x) => ontoggle(x, !x.enabled))}>{a.enabled ? "Turn off" : "Turn on"}</MenuItem>{/if}
		{#if editHref}<MenuItem icon="pencil" disabled={!a.indexed} onselect={() => pick((x) => void goto(editHref(x)))}>Edit</MenuItem>{/if}
		{#if item}<MenuItem icon="square-check" onselect={() => pick(() => void goto(item))}>Open {a.madeBy?.key}</MenuItem>{/if}
		{#if oncopylink}<MenuItem icon="link" onselect={() => pick(oncopylink)}>Copy link</MenuItem>{/if}
		{#if onremove}
			<MenuDivider />
			<MenuItem icon="trash-2" tone="danger" disabled={!a.indexed} onselect={() => pick(onremove)}>Delete</MenuItem>
		{/if}
	</Menu>
{/if}

<style>
	.pad {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 12px;
	}
	.p-card {
		overflow: hidden;
	}
	table {
		table-layout: fixed;
		width: 100%;
	}
	table:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: -2px;
	}
	tbody tr:not(.p-tgroup) {
		cursor: pointer;
	}
	.p-int-name {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}
	/* The badge is taller than the line, which Pane's cell stack would cut; the title shortens itself. */
	.p-cellstack > .p-int-name {
		overflow: visible;
	}
	/* Over the cell stack's quiet last line. */
	.p-cellstack > .p-ell.p-t-danger {
		color: var(--danger-text);
	}
	.p-cellstack > .p-ell.p-t-warning {
		color: var(--warning-text);
	}
	.sub {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-width: 0;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.ic {
		display: inline-flex;
	}
	.ic :global(.p-i) {
		color: inherit;
	}
	.r {
		text-align: end;
	}
	.acts {
		display: inline-flex;
		gap: 2px;
	}
</style>
