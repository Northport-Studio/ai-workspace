<script lang="ts">
	import { AppRail, ContextMenu, type ContextMenuItem, type RailItem } from "@yard/shared/ui";
	import { PLACES } from "./places.ts";
	import type { ShellState } from "./shell.svelte.ts";

	/**
	 * The shell's rail (plan F38): Yard's apps in order (less the hidden ones), then the mods' `rail.app` slot, and at
	 * the foot Settings and the account. A right-click on an app offers to hide it; the hidden ones come back from the
	 * same menu.
	 */
	interface Props {
		shell: ShellState;
		/** Short windows: tighter buttons. */
		dense?: boolean;
	}

	let { shell, dense = false }: Props = $props();

	const items: RailItem[] = $derived([
		...shell.rail.map((p) => ({ id: p.id, label: p.label, icon: p.icon, href: shell.hrefOf(p.id), count: p.count ? shell.count(p.id) || undefined : undefined })),
		...shell.mods.railApps.map((m) => ({ id: `mod:${m.key}`, label: m.label, icon: m.icon, href: m.href, count: m.count || undefined, slot: "rail.app", mod: m.mod })),
	]);
	const foot: RailItem[] = $derived([
		{ id: "settings", label: "Settings", icon: "settings", href: `?org-settings=general` },
		{ id: "account", label: "Account", icon: "user", href: `?account=profile` },
	]);

	// ui-state: which app the right-click was on, for the menu's "Hide" row
	let target = $state<string | null>(null);

	const menu: ContextMenuItem[] = $derived.by(() => {
		const place = PLACES.find((p) => p.id === target);
		const hidden = PLACES.filter((p) => shell.frame.hiddenRail.includes(p.id));
		return [
			...(place && place.id !== "home" ? [{ id: `hide:${place.id}`, label: `Hide ${place.label} from the rail`, icon: "eye-off" as const }] : []),
			...(hidden.length ? [{ id: "h", label: "Hidden apps", heading: true }, ...hidden.map((p) => ({ id: `show:${p.id}`, label: p.label, icon: p.icon }))] : []),
			...(!place && !hidden.length ? [{ id: "none", label: "Right-click an app to hide it", disabled: true }] : []),
		];
	});

	function select(id: string) {
		const [act, place] = id.split(":");
		if (place && (act === "hide" || act === "show")) shell.frame.setRailHidden(place, act === "hide");
	}

	function aim(event: MouseEvent) {
		const button = (event.target as HTMLElement | null)?.closest<HTMLElement>(".p-rail-btn");
		const label = button?.dataset.tip;
		target = PLACES.find((p) => p.label === label)?.id ?? null;
	}
</script>

<ContextMenu items={menu} label="Rail" onselect={select} class="rail-menu" oncontextmenucapture={aim}>
	<AppRail {items} active={shell.app ?? undefined} home={shell.hrefOf("home")} footItems={foot} {dense} label="Apps" />
</ContextMenu>

<style>
	:global(.rail-menu) {
		grid-area: rail;
		display: flex;
		min-height: 0;
	}
</style>
