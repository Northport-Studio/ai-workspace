<script lang="ts" module>
	export interface RuleCardAgent {
		id: string;
		provider: string;
		/** "Opus 5.5". */
		label: string;
	}

	export type RuleCardMode = "in_order" | "agent_picks";

	/** One action of a rule's ⋯ menu: Rename, Edit rule, Duplicate, Delete rule…. */
	export interface RuleCardAction {
		id: string;
		label: string;
		onselect: () => void;
		tone?: "default" | "danger";
		/** Why it cannot be done: the item is off and says so. */
		disabledReason?: string;
	}
</script>

<script lang="ts">
	/*
	 * A rule: its name, an ordered list of agents that is dragged into its order (or moved with the arrow keys), who may
	 * be added to it, In order or Agent picks, and what it says. `tag` is where it stands: from the workspace, or changed
	 * for this project. Stateless: what happens goes out through the callbacks.
	 */
	import type { Snippet } from "svelte";
	import Icon from "../Icon.svelte";
	import Select from "../controls/Select.svelte";
	import Tag from "../Tag.svelte";
	import { cx } from "../cx.ts";
	import AgentLogo from "./AgentLogo.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuItem from "../controls/MenuItem.svelte";
	import IconButton from "../IconButton.svelte";

	interface Props {
		name: string;
		instructions?: string | null;
		agents: RuleCardAgent[];
		/** Agents that can be added to it. */
		available?: RuleCardAgent[];
		mode: RuleCardMode;
		/** "Workspace", "Changed for this project", "Default". */
		tag?: string;
		/** The tag is the one that wants attention. */
		changed?: boolean;
		disabled?: boolean;
		onorder?: (ids: string[]) => void;
		onmode?: (mode: RuleCardMode) => void;
		/** Goes with `tag`: "Reset", for a rule changed here. */
		actions?: Snippet;
		/** The rule itself is dragged in the list of rules. */
		dragHandle?: Snippet;
		/** The rule's ⋯ menu; none, no menu. */
		menu?: RuleCardAction[];
		/** Drawn instead of the rule while `editing`: the rule edited in place. */
		editor?: Snippet;
		editing?: boolean;
		/** Only the agents and how they pick, for a rule's editor: no name, tag, menu or instructions. */
		bare?: boolean;
	}

	let { name, instructions, agents, available = [], mode, tag, changed = false, disabled = false, onorder, onmode, actions, dragHandle, menu = [], editor, editing = false, bare = false }: Props = $props();
	let menuAnchor = $state<HTMLElement | null>(null);

	const MODES = [
		{ value: "in_order", label: "In order" },
		{ value: "agent_picks", label: "Agent picks" },
	];

	let dragging = $state<string | null>(null);
	let addAnchor = $state<HTMLElement | null>(null);
	const addable = $derived(available.filter((one) => !agents.some((agent) => agent.id === one.id)));

	const ids = () => agents.map((agent) => agent.id);
	function moved(id: string, to: number): string[] {
		const list = ids().filter((one) => one !== id);
		list.splice(Math.max(0, Math.min(list.length, to)), 0, id);
		return list;
	}
	function dropOn(target: string) {
		const from = dragging;
		dragging = null;
		if (!from || from === target) return;
		onorder?.(moved(from, ids().indexOf(target)));
	}
	function keys(event: KeyboardEvent, id: string, at: number) {
		if (!onorder) return;
		if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
			event.preventDefault();
			if (at > 0) onorder(moved(id, at - 1));
		} else if (event.key === "ArrowRight" || event.key === "ArrowDown") {
			event.preventDefault();
			if (at < agents.length - 1) onorder(moved(id, at + 1));
		} else if ((event.key === "Delete" || event.key === "Backspace") && agents.length > 1) {
			event.preventDefault();
			onorder(ids().filter((one) => one !== id));
		}
	}
</script>

{#if editor && editing}
<section class="flex min-w-0 flex-col px-3 py-3" aria-label="Edit {name}" data-crew-rule={name} data-rule-editing>{@render editor()}</section>
{:else}
<section class={cx("flex min-w-0 gap-2", !bare && "px-3 py-2.5")} aria-label={name} data-crew-rule={bare ? undefined : name} data-rule-changed={changed ? "" : undefined}>
	{#if dragHandle}<span class="flex-none pt-0.5">{@render dragHandle()}</span>{/if}
	<div class="flex min-w-0 flex-1 flex-col gap-1.5">
		{#if !bare}
		<div class="flex min-w-0 items-center gap-2">
			<h3 class="m-0 min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) font-semibold text-fg">{name}</h3>
			{#if actions}{@render actions()}{/if}
			{#if tag}<span data-crew-changed={changed ? "" : undefined} data-rule-tag><Tag class={changed ? "border-warn bg-warn-bg text-warn-text" : ""}>{tag}</Tag></span>{/if}
			{#if menu.length}
				<span class="flex flex-none max-sm:[&_button]:size-11" data-rule-menu><IconButton label="Rule actions for {name}" size={28} variant="bare" {disabled} active={!!menuAnchor} onclick={(event: MouseEvent) => (menuAnchor = menuAnchor ? null : (event.currentTarget as HTMLElement))}><Icon name="ellipsis" size={16} /></IconButton></span>
			{/if}
		</div>
		{/if}
		<div class="flex min-w-0 flex-wrap items-center gap-2">
			<ol class="m-0 flex min-w-0 flex-1 list-none flex-wrap items-center gap-1.5 p-0" aria-label="Agents, in order" data-rule-agents>
				{#each agents as agent, index (agent.id)}
					<li
						class={cx("inline-flex h-8 min-w-0 items-center gap-1.5 rounded-(--r-2) border border-line bg-(--panel) px-2 text-(length:--text-sm)/(--lh) font-medium text-fg", onorder && !disabled && "cursor-grab", dragging === agent.id && "opacity-50")}
						draggable={!!onorder && !disabled}
						tabindex={onorder && !disabled ? 0 : undefined}
						data-crew-agent={agent.label}
						ondragstart={(event) => {
							dragging = agent.id;
							event.dataTransfer?.setData("text/plain", agent.id);
						}}
						ondragover={(event) => event.preventDefault()}
						ondrop={(event) => {
							event.preventDefault();
							dropOn(agent.id);
						}}
						ondragend={() => (dragging = null)}
						onkeydown={(event) => keys(event, agent.id, index)}
					>
						<span class="tabular-nums text-(--text-2)">{index + 1}</span><AgentLogo provider={agent.provider} size={16} /><span class="min-w-0 truncate">{agent.label}</span>
					</li>
				{:else}
					<li class="flex items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)"><Icon name="triangle-alert" size={14} />No agent on this rule</li>
				{/each}
				{#if onorder && !disabled && addable.length}
					<li>
						<button type="button" class="inline-flex h-8 items-center gap-1 rounded-(--r-2) border border-dashed border-line-strong bg-transparent px-2 text-(length:--text-sm)/(--lh) text-(--text-2) hover:bg-(--hover) hover:text-fg" data-rule-add-agent onclick={(event) => (addAnchor = addAnchor ? null : event.currentTarget)}><Icon name="plus" size={14} />Add</button>
					</li>
				{/if}
			</ol>
			{#if onmode}<span class="w-[132px] flex-none" data-rule-mode><Select label="How {name} picks" hideLabel full value={mode} options={MODES} {disabled} onchange={(value) => onmode(value as RuleCardMode)} /></span>
			{:else}<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{mode === "agent_picks" ? "Agent picks" : "In order"}</span>{/if}
		</div>
		{#if instructions && !bare}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{instructions}</p>{/if}
	</div>
</section>

{/if}

{#if menuAnchor}
	<Menu anchor={menuAnchor} placement="bottom-end" width={200} label="Rule actions for {name}" onclose={() => (menuAnchor = null)}>
		{#each menu as item (item.id)}
			<MenuItem tone={item.tone ?? "default"} disabled={!!item.disabledReason} onselect={() => ((menuAnchor = null), item.onselect())}>
				<span class="flex min-w-0 flex-col" data-rule-action={item.id} title={item.disabledReason}>
					<span class="truncate">{item.label}</span>
					{#if item.disabledReason}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{item.disabledReason}</span>{/if}
				</span>
			</MenuItem>
		{/each}
	</Menu>
{/if}

{#if addAnchor}
	<Menu anchor={addAnchor} placement="bottom-start" width={240} label="Add an agent to {name}" onclose={() => (addAnchor = null)}>
		{#each addable as agent (agent.id)}
			<MenuItem onselect={() => ((addAnchor = null), onorder?.([...ids(), agent.id]))}>
				{#snippet leading()}<AgentLogo provider={agent.provider} size={16} />{/snippet}
				<span class="truncate" data-rule-addable={agent.label}>{agent.label}</span>
			</MenuItem>
		{/each}
	</Menu>
{/if}
