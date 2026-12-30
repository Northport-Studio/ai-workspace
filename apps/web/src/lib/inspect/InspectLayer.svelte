<script lang="ts">
	/*
	 * Inspect mode drawn over the page (⌥I): an outline round every part a mod fills (every element with `data-slot`),
	 * a label on it with the slot's kind and the mod (`home widget · Running`), the slot's Popover from the label
	 * clicked, and the pill at the bottom with Done. The page under it keeps working. The project's tab row opens its
	 * own popover (ProjectWork). State: `inspect.svelte.ts`, made once and given by the layout that mounts it.
	 *
	 * Its key: the command registry's `inspect` when `registry` is given (the new shell), else a row of the older
	 * hotkeys table (`register`). Escape leaves it either way.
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
		/** The command registry: Inspect provides its `inspect` command there instead of a hotkey row. */
		registry?: { provide(id: string, run: () => void): () => void };
	}
	let { inspect, views, register, registry }: Props = $props();

	/** The label buttons, by region: where a popover opens. */
	const anchors: Record<string, HTMLButtonElement | null> = $state({}); // ui-state: the label elements the popovers anchor to

	$effect(() => {
		const leave: Hotkey = { keys: "Escape", label: "Leave Inspect", group: "General", hidden: true, whileTyping: true, when: () => inspect.on, run: () => inspect.back() };
		if (registry) {
			const offCommand = registry.provide("inspect", () => inspect.toggle());
			const offKeys = register([leave]);
			return () => {
				offCommand();
				offKeys();
			};
		}
		return register([{ keys: KEYS.inspect, label: "Inspect: which mod fills each part", group: "General", whileTyping: true, run: () => inspect.toggle() }, leave]);
	});
	$effect(() => {
		if (inspect.on) return inspect.watch();
	});

	const picked = $derived(inspect.pickedRegion);
	const project = $derived(inspect.inProject);
</script>

{#if inspect.on}
	<div class="layer" data-inspect>
		{#each inspect.regions as region (region.id)}
			{@const on = inspect.picked === region.id}
			<div class={["region", { on }]} style="left:{region.rect.left}px;top:{region.rect.top}px;width:{region.rect.width}px;height:{region.rect.height}px" data-inspect-region={region.kind} data-inspect-mod={region.mod}>
				<button type="button" bind:this={anchors[region.id]} class={["tag", { inside: region.rect.top < 12 }]} aria-expanded={on} onclick={() => inspect.pick(region.id)}>
					{slotLabel(region.kind)} <span class="by">· {region.note ?? inspect.nameOf(region.mod)}</span>
				</button>
			</div>
		{/each}

		<div class="pill" role="status" data-inspect-pill>
			<b class="name">Inspect</b>
			<span class="keys"><Kbd>{formatKeys(KEYS.inspect)}</Kbd></span>
			<span class="say">
				{#if project}tabs, panes, cards and actions in a project are mods too.{:else}every part of this page comes from a mod. Click one to switch, add or change it.{/if}
			</span>
			<button type="button" class="p-btn sm done" onclick={() => inspect.close()}>Done</button>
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

<style>
	.layer {
		position: fixed;
		inset: 0;
		z-index: 55;
		pointer-events: none;
	}
	.region {
		position: absolute;
		border: 2px solid var(--info);
		border-radius: var(--r-3);
		background: color-mix(in srgb, var(--info) 5%, transparent);
	}
	.region.on {
		border-width: 3px;
		background: color-mix(in srgb, var(--info) 10%, transparent);
	}
	.tag {
		position: absolute;
		top: -11px;
		right: 10px;
		max-width: calc(100% - 20px);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		padding: 1px 7px;
		border: 0;
		border-radius: var(--r-2);
		background: var(--info);
		color: var(--bg);
		font: inherit;
		font-size: var(--text-sm);
		font-weight: 600;
		line-height: 16px;
		cursor: pointer;
		pointer-events: auto;
	}
	.tag.inside {
		top: 4px;
	}
	.tag:focus-visible {
		box-shadow: var(--focus);
		outline: none;
	}
	.by {
		font-weight: 400;
		opacity: 0.75;
	}
	.pill {
		position: fixed;
		bottom: calc(18px + env(safe-area-inset-bottom, 0px));
		left: 50%;
		transform: translateX(-50%);
		display: flex;
		align-items: center;
		gap: var(--s3);
		max-width: calc(100vw - 32px);
		padding: var(--s2) var(--s2) var(--s2) var(--s4);
		border-radius: 999px;
		background: var(--toast-bg);
		color: var(--toast-text);
		font-size: var(--text-sm);
		line-height: var(--lh);
		box-shadow: var(--shadow-3);
		pointer-events: auto;
	}
	.name {
		color: var(--accent);
	}
	.say {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.done {
		flex: none;
	}
	@media (max-width: 639px) {
		.keys {
			display: none;
		}
	}
</style>
