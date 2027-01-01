<script lang="ts">
	/*
	 * Admin › System › Instance settings: the settings that were environment variables. Stateless: the system is
	 * `./instance-settings.svelte.ts`.
	 */
	import { Button, Select, Switch, Tag, TextField } from "@yard/shared/ui";
	import { type InstanceSettingsSystem, sourceText } from "./instance-settings.svelte.ts";

	interface Props {
		system: InstanceSettingsSystem;
	}

	let { system }: Props = $props();
</script>

<section class="p-setgroup" aria-labelledby="admin-instance-settings" data-admin-instance-settings>
	<div class="p-setgroup-head">
		<h2 id="admin-instance-settings">Instance settings</h2>
		<span class="p-c3">What used to be environment variables. A variable set in the API's environment still wins.</span>
	</div>
	<div class="p-setgroup-body">
		{#each system.settings as s (s.key)}
			{@const locked = s.source === "env" || system.busy === s.key}
			<div class="p-setting" class:wide={s.kind === "text" || s.kind === "list"} data-instance-setting={s.key}>
				<div class="p-setting-text">
					<span class="p-setting-label">{s.label} {#if s.source !== "default"}<Tag>{s.source === "env" ? "Environment" : "Set here"}</Tag>{/if}</span>
					<span class="p-setting-desc">{s.description}</span>
					<span class="p-setting-desc"><span class="p-mono">{s.key}</span> · {sourceText(s)}</span>
				</div>
				<div class="p-setting-ctl">
					{#if s.kind === "switch"}
						<Switch checked={s.value === "true"} label={s.label} disabled={locked} onchange={(on) => system.save(s.key, on ? "true" : "false")} />
					{:else if s.kind === "choice"}
						<Select size="sm" label={s.label} hideLabel value={s.value} disabled={locked} options={(s.options ?? []).map((o) => ({ value: o, label: o }))} onchange={(v) => system.save(s.key, v)} />
					{:else}
						<TextField size="sm" ariaLabel={s.label} mono value={system.draftOf(s)} placeholder={s.kind === "list" ? "none" : "not set"} disabled={locked} oninput={(v) => system.edit(s.key, v)} />
						<Button size="sm" variant="secondary" disabled={locked || !system.dirty(s)} onclick={() => system.save(s.key, system.draftOf(s))}>Save</Button>
					{/if}
				</div>
			</div>
		{/each}
	</div>
</section>
