<script lang="ts">
	/*
	 * The item head's labels (wave 18): its label tags, and a menu of the org's and the project's labels to put on or
	 * take off, or a new one made there ("New label…", the project's or the whole org's).
	 */
	import { untrack } from "svelte";
	import { Button, DialogBody, DialogFooter, DialogHeader, LabelTag, Menu, MenuDivider, MenuItem, Modal, Segmented, TextField } from "@yard/shared/ui";
	import { labelColor } from "./format.ts";
	import type { ItemLabels } from "./item-labels.svelte.ts";

	interface Props {
		labels: ItemLabels;
	}

	let { labels }: Props = $props();

	let anchor = $state<HTMLElement | null>(null); // ui-state: the button the menu hangs from, while open
	let creating = $state(false); // ui-state: the New label dialog is showing
	let name = $state(""); // ui-state: the new label's name, until it is made
	let scope = $state<"project" | "org">("project"); // ui-state: whose the new label is, until it is made

	// The labels on offer, again whenever the item shown is in another project.
	const project = $derived(labels.item()?.projectId ?? null);
	$effect(() => {
		if (project) untrack(() => void labels.load());
	});

	async function create() {
		if (!name.trim()) return;
		if (await labels.create(name, scope)) {
			creating = false;
			name = "";
		}
	}
</script>

<span class="labels" data-item-labels>
	{#each labels.picked as l (l.id)}<LabelTag color={labelColor(l.color)}>{l.name}</LabelTag>{/each}
	{#if !labels.readOnly}
		<Button size="sm" variant="ghost" icon="tag" loading={labels.busy === "save"} haspopup="menu" expanded={!!anchor} onclick={(e: MouseEvent) => (anchor = anchor ? null : (e.currentTarget as HTMLElement))} data-item-labels-add>{labels.picked.length ? "Edit" : "Label"}</Button>
	{/if}
</span>
{#if anchor}<Menu {anchor} label="Labels" placement="bottom-start" onclose={() => (anchor = null)}>
	{#if !labels.loaded}
		<MenuItem disabled onselect={() => {}}>Loading…</MenuItem>
	{:else if labels.choices.length === 0}
		<MenuItem disabled onselect={() => {}}>No labels yet</MenuItem>
	{/if}
	{#each labels.choices as l (l.id)}
		<MenuItem checked={labels.pickedIds.includes(l.id)} toggle onselect={() => void labels.toggle(l.id)}>{l.name}{l.projectId ? "" : " · org"}</MenuItem>
	{/each}
	<MenuDivider />
	<MenuItem icon="plus" onselect={() => { anchor = null; creating = true; }}>New label…</MenuItem>
</Menu>{/if}

{#if creating}
	<Modal width={420} label="New label" onclose={() => (creating = false)}>
		<DialogHeader title="New label" description="Put on this item now, and offered on the others." />
		<DialogBody>
			<TextField label="Name" value={name} autofocus placeholder="Bug" error={labels.error} oninput={(v) => (name = v)} onkeydown={(e) => e.key === "Enter" && void create()} name="label-name" />
			<Segmented label="For" value={scope} items={[{ value: "project", label: "This project" }, { value: "org", label: "Every project" }]} onchange={(v) => (scope = v as "project" | "org")} />
		</DialogBody>
		<DialogFooter>
			<Button variant="secondary" size="sm" onclick={() => (creating = false)}>Cancel</Button>
			<Button variant="primary" size="sm" disabled={!name.trim()} loading={labels.busy === "create"} onclick={() => void create()} data-item-label-create>Make it</Button>
		</DialogFooter>
	</Modal>
{/if}

<style>
	.labels {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--s1);
	}
</style>
