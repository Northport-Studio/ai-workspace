<script lang="ts">
	/*
	 * Inspect mode drawn over the page (⌥I): an outline round every part a mod fills, a label on it with the slot's
	 * kind and the mod (`home widget · Running`), the popover of the label clicked, and the pill at the bottom with
	 * Done. The page under it keeps working. The project's tab row opens its own popover (ProjectWork). State:
	 * `inspect.svelte.ts`, made once and given by the workspace layout.
	 */
	import { Kbd, Popover } from "@yard/shared/ui";
	import { goto } from "$app/navigation";
	import { formatKeys, KEYS, type Hotkey } from "#lib/hotkeys.svelte.ts";
	import type { Inspect } from "./inspect.svelte.ts";
	import { slotLabel } from "./slots.ts";
	import SlotPopover from "./SlotPopover.svelte";
	import ModSwitchAskDialog from "#lib/mods/ModSwitchAskDialog.svelte";

	interface Props {
		inspect: Inspect;
		/** The views registered now: a part's own title for its popover. */
		views: readonly { mod: string; view: { title: string; slots: readonly string[] } }[];
		/** Adds Inspect's keys to the app's hotkeys (`hotkeys.register`); returns what takes them away. */
		register: (rows: Hotkey[]) => () => void;
	}
	let { inspect, views, register }: Props = $props();

	/** The label buttons, by region: where a popover opens. */
	const anchors: Record<string, HTMLButtonElement | null> = $state({}); // ui-state: the label elements the popovers anchor to

	$effect(() =>
		register([
			{ keys: KEYS.inspect, label: "Inspect: which mod fills each part", group: "General", whileTyping: true, run: () => inspect.toggle() },
			{ keys: "Escape", label: "Leave Inspect", group: "General", hidden: true, whileTyping: true, when: () => inspect.on, run: () => inspect.back() },
		]),
	);
	$effect(() => {
		if (inspect.on) return inspect.watch();
	});

	const picked = $derived(inspect.pickedRegion);
	const project = $derived(inspect.inProject);
</script>

{#if inspect.on}
	<div class="pointer-events-none fixed inset-0 z-[55]" data-inspect>
		{#each inspect.regions as region (region.id)}
			{@const on = inspect.picked === region.id}
			{@const inside = region.rect.top < 12}
			<div
				class={["absolute rounded-(--r-3) border-info", on ? "border-[3px] bg-info/10" : "border-2 bg-info/5"]}
				style="left:{region.rect.left}px;top:{region.rect.top}px;width:{region.rect.width}px;height:{region.rect.height}px"
				data-inspect-region={region.kind}
				data-inspect-mod={region.mod}
			>
				<button
					type="button"
					bind:this={anchors[region.id]}
					class={["pointer-events-auto absolute right-2.5 max-w-[calc(100%-20px)] cursor-pointer truncate whitespace-nowrap rounded-(--r-2) border-0 bg-info px-[7px] py-px text-(length:--text-sm)/(--lh) font-semibold leading-4 text-bg", inside ? "top-1" : "-top-[11px]"]}
					aria-expanded={on}
					onclick={() => inspect.pick(region.id)}
				>
					{slotLabel(region.kind)} <span class="font-normal opacity-75">· {region.note ?? inspect.nameOf(region.mod)}</span>
				</button>
			</div>
		{/each}

		<div class="pointer-events-auto fixed bottom-[18px] left-1/2 flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-3 rounded-full bg-(--text) py-2 pl-4 pr-2 text-(length:--text-sm)/(--lh) text-(--bg) shadow-overlay" role="status" data-inspect-pill>
			<b class="text-accent">Inspect</b>
			<span class="max-sm:hidden"><Kbd>{formatKeys(KEYS.inspect)}</Kbd></span>
			<span class="min-w-0 truncate">
				{#if project}tabs, panes, cards and actions in a project are mods too.{:else}every part of this page comes from a mod. Click one to switch, add or change it.{/if}
			</span>
			<button type="button" class="h-7 flex-none cursor-pointer rounded-(--r-2) border border-(--bg)/30 bg-transparent px-2.5 text-(length:--text-sm)/(--lh) font-semibold text-(--bg) hover:bg-(--bg)/10" onclick={() => inspect.close()}>Done</button>
		</div>
	</div>

	{#if picked && picked.kind !== "project.tabs"}
		{@const from = inspect.nameOf(picked.mod)}
		<Popover anchor={anchors[picked.id] ?? null} placement="bottom-end" width={300} label={`${slotLabel(picked.kind)}: what fills it`} onclose={() => inspect.pick(null)}>
			<SlotPopover
				title={inspect.titleOf(picked, views)}
				{from}
				kind={picked.kind}
				label={slotLabel(picked.kind)}
				mods={inspect.modsIn(picked)}
				needs={inspect.needsOf(picked.mod)}
				loading={inspect.loading}
				error={inspect.error}
				busy={inspect.busy}
				canEdit={inspect.canEdit}
				modHref={picked.mod && picked.mod !== "core" ? inspect.modHref(picked.mod) : null}
				addHref={inspect.makeHref(`Add a ${slotLabel(picked.kind)} (${picked.kind}) that `)}
				describing={inspect.describing}
				ondescribe={(text) => (inspect.describing = text)}
				onmake={(text) => {
					inspect.close();
					void goto(inspect.makeHref(text));
				}}
				onturn={(id, on) => void inspect.turn(id, on)}
			/>
		</Popover>
	{/if}
{/if}

<!-- Outside Inspect too: the project tabs popover turns mods through the same state. -->
<ModSwitchAskDialog ask={inspect.ask} />
