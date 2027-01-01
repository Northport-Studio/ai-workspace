<script lang="ts">
	/*
	 * The mod editor's "Keys" (prototype "mod-editor"): each key the mod needs, whether it is set (never its value), and
	 * whose key it is: Org, Mine or Each member. That choice edits `needs` in mod.json and goes out with the next draft;
	 * a value is set here for the org (an org key) or for me.
	 */
	import { Button, Segmented, TextField } from "@yard/shared/ui";
	import type { ModWorkbenchState } from "./mod-workbench.svelte.ts";
	import { KEY_CHOICES } from "./workbench.ts";

	interface Props {
		workbench: ModWorkbenchState;
		canEdit: boolean;
	}

	let { workbench, canEdit }: Props = $props();
	let setting = $state<string | null>(null); // ui-state: the key whose value field is open
</script>

<section class="keys" aria-label="Keys" data-mod-keys>
	<h2 class="p-strong">Keys</h2>
	{#each workbench.keys as key (key.name)}
		<div class="key" data-mod-key={key.name}>
			<div class="key-row">
				<div class="p-grow">
					<span class="p-mono p-sm">{key.name}</span>
					<div class="p-c2 p-sm">{workbench.keyStatus(key)}</div>
				</div>
				<Segmented size="sm" role="radio" label={`Whose ${key.name}`} disabled={!canEdit} value={key.scope} items={KEY_CHOICES.map((c) => ({ value: c.value, label: c.label, title: c.title }))} onchange={(scope) => workbench.setScope(key.name, scope as (typeof KEY_CHOICES)[number]["value"])} />
			</div>
			{#if setting === key.name}
				<div class="key-set">
					<TextField size="sm" mono ariaLabel={`${key.name}'s value`} placeholder={workbench.keySetsFor(key) === "org" ? "The org's key" : "Your key"} type="password" value={workbench.values[key.name] ?? ""} autofocus oninput={(v) => workbench.type(key.name, v)} onenter={() => void workbench.saveKey(key)} class="p-grow" />
					<Button variant="primary" size="sm" loading={workbench.busy === `key:${key.name}`} disabled={!workbench.values[key.name]?.trim()} onclick={() => void workbench.saveKey(key).then(() => (setting = null))}>Save</Button>
				</div>
			{:else if workbench.setup}
				<span><Button variant="ghost" size="sm" onclick={() => (setting = key.name)}>{workbench.keySetsFor(key) === "org" ? "Set the org's key" : "Set mine"}</Button></span>
			{/if}
		</div>
	{:else}
		<p class="p-c3 p-sm none">It needs no keys.</p>
	{/each}
</section>

<style>
	.keys {
		display: flex;
		flex-direction: column;
	}
	h2 {
		margin: 0 0 6px;
		font-size: var(--text-md);
	}
	.key {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px 0;
		border-bottom: 1px solid var(--line);
	}
	.key-row {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 8px;
	}
	.key-set {
		display: flex;
		gap: 8px;
	}
	.none {
		margin: 0;
	}
</style>
