<script lang="ts">
	import type { Snippet } from "svelte";
	import { AppRail, Avatar, ContextMenu, type ContextMenuItem, type RailItem } from "@yard/shared/ui";
	import { offRailPlaces, PLACES } from "./places.ts";
	import type { RailHover } from "./rail-hover.svelte.ts";
	import type { ShellState } from "./shell.svelte.ts";

	/**
	 * The shell's rail (plan F38): Yard's apps in order (less the hidden ones), then the mods' `rail.app` slot, and at
	 * the foot Settings and the account. A right-click on an app offers to hide it; the hidden ones come back from the
	 * same menu. Resting on an app that has a hover card (`hover`) shows it beside the rail (`card` draws it).
	 */
	interface Props {
		shell: ShellState;
		/** Short windows: tighter buttons. */
		dense?: boolean;
		/** The rail's hover cards, and what each draws (given the app's id). */
		hover?: RailHover;
		card?: Snippet<[string]>;
	}

	let { shell, dense = false, hover, card }: Props = $props();
	const me = $derived(shell.me);

	const idOfButton = (el: EventTarget | null): { id: string; top: number } | null => {
		const button = (el as HTMLElement | null)?.closest?.<HTMLElement>(".p-rail-btn");
		const place = button ? PLACES.find((p) => p.label === button.dataset.tip) : undefined;
		return button && place ? { id: place.id, top: button.getBoundingClientRect().top } : null;
	};

	function over(event: PointerEvent) {
		if (!hover || !card || event.pointerType === "touch") return;
		const at = idOfButton(event.target);
		if (at) hover.enter(at.id, at.top);
		else hover.leave();
	}

	const items: RailItem[] = $derived([
		...shell.rail.map((p) => ({
			id: p.id,
			label: p.label,
			icon: p.icon,
			href: shell.hrefOf(p.id),
			count: p.count ? shell.count(p.id) || undefined : undefined,
			// Runs: a red dot (over the count) while a run of the scope failed in the last day (`counts.runs.failed`).
			dot: p.id === "runs" && shell.count("runs", "failed") ? ("danger" as const) : undefined,
			sep: p.sep,
			keys: p.keys?.toUpperCase(),
		})),
		...shell.mods.railApps.map((m) => ({ id: `mod:${m.key}`, label: m.label, icon: m.icon, href: m.href, count: m.count || undefined, slot: "rail.app", mod: m.mod })),
	]);
	const footRows: RailItem[] = $derived([{ id: "settings", label: "Settings", icon: "settings", href: `?org-settings=general` }, ...(me ? [] : [{ id: "account", label: "Account", icon: "user" as const, href: `?account=profile` }])]);

	// ui-state: which app the right-click was on, for the menu's "Hide" row
	let target = $state<string | null>(null);

	const menu: ContextMenuItem[] = $derived.by(() => {
		const place = PLACES.find((p) => p.id === target);
		const hidden = PLACES.filter((p) => p.rail !== false && shell.frame.hiddenRail.includes(p.id));
		const more = offRailPlaces(shell.frame.featuresOff);
		return [
			...(place && place.id !== "home" && place.rail !== false ? [{ id: `hide:${place.id}`, label: `Hide ${place.label} from the rail`, icon: "eye-off" as const }] : []),
			...(hidden.length ? [{ id: "h", label: "Hidden apps", heading: true }, ...hidden.map((p) => ({ id: `show:${p.id}`, label: p.label, icon: p.icon }))] : []),
			...(more.length ? [{ id: "m", label: "More apps", heading: true }, ...more.map((p) => ({ id: `open:${p.id}`, label: p.label, icon: p.icon }))] : []),
		];
	});

	function select(id: string) {
		const [act, place] = id.split(":");
		if (place && (act === "hide" || act === "show")) shell.frame.setRailHidden(place, act === "hide");
		if (place && act === "open") shell.goto(shell.hrefOf(place));
	}

	function aim(event: MouseEvent) {
		const button = (event.target as HTMLElement | null)?.closest<HTMLElement>(".p-rail-btn");
		const label = button?.dataset.tip;
		target = PLACES.find((p) => p.label === label)?.id ?? null;
	}
</script>

<ContextMenu items={menu} label="Rail" onselect={select} class="rail-menu" oncontextmenucapture={aim}>
	<AppRail {items} active={shell.app ?? undefined} home={shell.hrefOf("home")} footItems={footRows} {dense} label="Apps" onpointerover={over} onpointerleave={() => hover?.leave()} onclick={() => hover?.close()}>
		{#snippet foot()}
			{#if me}
				<a class="p-rail-btn rail-me" href="?account=profile" aria-label="Account" data-tip="Account"><Avatar name={me.name} seed={me.seed} size={24} /></a>
			{/if}
		{/snippet}
	</AppRail>
</ContextMenu>
{#if hover?.shown && card}
	{@const shown = hover.shown}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="p-popover is-open rail-card"
		role="dialog"
		aria-label={PLACES.find((p) => p.id === shown.id)?.label}
		data-slot="nav.hover"
		style:top={`${Math.max(8, Math.min(shown.top - 8, window.innerHeight - 320))}px`}
		onpointerenter={() => hover.keep()}
		onpointerleave={() => hover.leave()}
		onclick={() => hover.close()}
		onkeydown={(event) => event.key === "Escape" && hover.close()}
	>
		<div class="p-popover-head">{PLACES.find((p) => p.id === shown.id)?.label}</div>
		<div class="p-popover-body">{@render card(shown.id)}</div>
	</div>
{/if}

<style>
	:global(.rail-menu) {
		grid-area: rail;
		display: flex;
		min-height: 0;
	}
	.rail-card {
		left: 52px;
	}
</style>
