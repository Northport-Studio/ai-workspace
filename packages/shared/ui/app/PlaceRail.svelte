<script lang="ts" module>
	import type { IconName } from "../icons.ts";

	/**
	 * A badge on a place's square: a count (`count`), a count in the warning colour (`warn`), or a red mark (`mark`, a
	 * failing monitor). `label` names it for a screen reader: "3 need you", "1 failing".
	 */
	export interface RailBadge {
		kind: "count" | "warn" | "mark";
		value?: number;
		label: string;
	}

	/** A place of the rail: Home, Work, Library, Chats, Files, Live, Feedback. */
	export interface RailPlace {
		id: string;
		label: string;
		icon: IconName;
		href: string;
		/** The place the list shows: only its square lights up. */
		current?: boolean;
		badge?: RailBadge | null;
	}

	/** A button at the rail's foot: Repositories, People, Settings. */
	export interface RailFootItem {
		id: string;
		label: string;
		icon: IconName;
		current?: boolean;
	}
</script>

<script lang="ts">
	/*
	 * The rail of places beside the list: Start work, then every place as a 32px square with its name under it on a fixed
	 * 64px step, and at the foot Repositories, People and Settings (the runner's dot on it). It answers "where can I go";
	 * its badges keep what needs attention in sight whatever the list shows.
	 */
	import type { StatusTone } from "../Status.svelte";
	import Icon from "../Icon.svelte";
	import { dragKinds } from "../dnd/item.ts";
	import { HOLD_MS } from "../dnd/hold.ts";

	interface Props {
		places: RailPlace[];
		foot?: RailFootItem[];
		/** The runner's state, as a dot on Settings. */
		runner?: { label: string; tone: StatusTone; title?: string } | null;
		/** "+" at the top: the work composer. Left out for viewers. */
		onstartwork?: () => void;
		startWorkKeys?: string;
		/** A place was clicked without a modifier key. */
		onplace: (place: RailPlace) => void;
		/** A foot button was pressed. */
		onfoot?: (id: string) => void;
		/** A drawer's roomier rail. */
		roomy?: boolean;
		/** An item dragged from a list was held over a place: open it, so the item can be dropped on a row of its list. */
		onholdplace?: (place: RailPlace) => void;
	}

	let { places, foot = [], runner = null, onstartwork, startWorkKeys, onplace, onfoot, roomy = false, onholdplace }: Props = $props();

	/** The place an item is held over, until it opens. */
	let holding = $state<string | null>(null);
	let holdTimer: ReturnType<typeof setTimeout> | undefined;
	function holdEnd() {
		clearTimeout(holdTimer);
		holding = null;
	}
	function holdOver(event: DragEvent, place: RailPlace) {
		if (!onholdplace || !dragKinds(event.dataTransfer?.types).items) return;
		event.preventDefault();
		if (holding === place.id) return;
		holdEnd();
		holding = place.id;
		holdTimer = setTimeout(() => {
			holding = null;
			if (!place.current) onholdplace(place);
		}, HOLD_MS);
	}
	function holdLeave(event: DragEvent) {
		if ((event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) return;
		holdEnd();
	}
	$effect(() => () => clearTimeout(holdTimer));

	function go(event: MouseEvent, place: RailPlace) {
		if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
		event.preventDefault();
		onplace(place);
	}

	const BADGE: Record<RailBadge["kind"], string> = { count: "bg-surface-active text-fg", warn: "bg-warn text-accent-contrast", mark: "bg-danger text-bg" };
	const DOT: Record<StatusTone, string> = { ok: "bg-ok", warn: "bg-warn", danger: "bg-danger", info: "bg-info", neutral: "bg-fg-muted" };
</script>

<nav aria-label="Places" class="frame-stone flex w-[72px] flex-none flex-col items-center overflow-y-auto overflow-x-hidden border-r border-line bg-bg-subtle" data-place-rail>
	<div class={["flex flex-none items-center", roomy ? "h-14" : "h-12"]}>
		{#if onstartwork}
			<button
				type="button"
				class={["grid flex-none place-items-center rounded-control border border-accent bg-accent p-0 text-accent-contrast hover:bg-accent-hover", roomy ? "size-11" : "size-8"]}
				aria-label="Start work"
				aria-keyshortcuts={startWorkKeys ? startWorkKeys.replace("⌘", "Meta+") : undefined}
				data-tip={startWorkKeys ? `Start work (${startWorkKeys})` : "Start work"}
				data-sidebar-start-work
				onclick={onstartwork}
			>
				<Icon name="plus" size={18} />
			</button>
		{/if}
	</div>
	<div class="flex flex-none flex-col items-center pt-1">
		{#each places as place (place.id)}
			{@const badge = place.badge}
			<a
				href={place.href}
				class={["group flex h-16 w-[68px] flex-none flex-col items-center justify-start gap-0.5 pt-1.5 text-small no-underline", place.current ? "font-semibold text-fg" : "text-fg-muted hover:text-fg"]}
				aria-current={place.current ? "page" : undefined}
				aria-label={badge ? `${place.label}, ${badge.label}` : place.label}
				data-rail-place={place.id}
				data-sidebar-nav={place.id}
				data-current={place.current ? "" : undefined}
				onclick={(event) => go(event, place)}
				ondragover={(event) => holdOver(event, place)}
				ondragleave={holdLeave}
				ondrop={(event) => (event.preventDefault(), holdEnd())}
				data-drop={holding === place.id ? "hold" : undefined}
			>
				<span class={["relative grid size-8 flex-none place-items-center rounded-control", place.current ? "bg-accent text-accent-contrast" : "group-hover:bg-surface-hover", holding === place.id && "outline outline-2 -outline-offset-2 outline-focus"]}>
					<Icon name={place.icon} size={roomy ? 20 : 18} />
					{#if badge}
						<span class={["absolute -right-1.5 -top-1.5 min-w-[18px] rounded-full border-2 border-bg-subtle px-1 text-center text-small font-semibold leading-[14px]", BADGE[badge.kind]]} aria-hidden="true" data-rail-badge={badge.kind}>{badge.kind === "mark" ? "!" : badge.value}</span>
					{/if}
				</span>
				<span class="max-w-full truncate leading-4">{place.label}</span>
			</a>
		{/each}
	</div>
	<span class="min-h-2 flex-1"></span>
	{#if foot.length || runner}
		<div class="flex flex-none flex-col items-center gap-2 border-t border-line px-2 py-3" data-sidebar-section="foot">
			{#each foot as item (item.id)}
				<span class="relative flex">
					<button
						type="button"
						class={["grid flex-none place-items-center rounded-control border-none", roomy ? "size-11" : "size-9", item.current ? "bg-accent text-accent-contrast" : "bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg"]}
						aria-label={item.label}
						aria-current={item.current ? "page" : undefined}
						data-tip={item.label}
						data-sidebar-foot={item.id}
						onclick={() => onfoot?.(item.id)}
					>
						<Icon name={item.icon} size={16} />
					</button>
					{#if item.id === "settings" && runner}
						<span class={["absolute bottom-1.5 right-1.5 box-content size-2 rounded-full border-2 border-bg-subtle", DOT[runner.tone]]} role="status" aria-label={runner.label} title={runner.title ? `${runner.label}: ${runner.title}` : runner.label} data-nav-runner={runner.tone}></span>
					{/if}
				</span>
			{/each}
		</div>
	{/if}
</nav>
