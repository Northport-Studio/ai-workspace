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

<section class="flex flex-col" aria-label="Keys" data-mod-keys>
	<h2 class="m-0 mb-1.5 text-(length:--text-md)/(--lh) font-semibold">Keys</h2>
	{#each workbench.keys as key (key.name)}
		<div class="flex flex-col gap-2 border-b border-line py-2.5" data-mod-key={key.name}>
			<div class="flex flex-wrap items-start gap-2">
				<div class="min-w-0 flex-1">
					<span class="font-mono text-(length:--text-sm)/(--lh)">{key.name}</span>
					<div class="text-(length:--text-sm)/(--lh) text-(--text-2)">{workbench.keyStatus(key)}</div>
				</div>
				<Segmented size="sm" role="radio" label={`Whose ${key.name}`} disabled={!canEdit} value={key.scope} items={KEY_CHOICES.map((c) => ({ value: c.value, label: c.label, title: c.title }))} onchange={(scope) => workbench.setScope(key.name, scope as (typeof KEY_CHOICES)[number]["value"])} />
			</div>
			{#if setting === key.name}
				<div class="flex gap-2">
					<TextField size="sm" mono ariaLabel={`${key.name}'s value`} placeholder={workbench.keySetsFor(key) === "org" ? "The org's key" : "Your key"} type="password" value={workbench.values[key.name] ?? ""} autofocus oninput={(v) => workbench.type(key.name, v)} onenter={() => void workbench.saveKey(key)} class="min-w-0 flex-1" />
					<Button variant="primary" size="sm" loading={workbench.busy === `key:${key.name}`} disabled={!workbench.values[key.name]?.trim()} onclick={() => void workbench.saveKey(key).then(() => (setting = null))}>Save</Button>
				</div>
			{:else if workbench.setup}
				<Button variant="ghost" size="sm" class="self-start" onclick={() => (setting = key.name)}>{workbench.keySetsFor(key) === "org" ? "Set the org's key" : "Set mine"}</Button>
			{/if}
		</div>
	{:else}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">It needs no keys.</p>
	{/each}
</section>
