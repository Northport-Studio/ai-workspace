<script lang="ts">
	/*
	 * The right column of Add a mod (prototype "mod-install"): the mod picked, what it adds, what it asks for (each need
	 * can be unticked), install for whom, updates, the `.yard/mods.lock` lines the install writes, Read the code, Copy
	 * and change and Install. Logic: `add-mod.svelte.ts`.
	 */
	import type { RepoModDto } from "@yard/shared/contract";
	import { needLabel } from "@yard/shared/mod";
	import { Button, Checkbox, Icon, RadioCard, Tag } from "@yard/shared/ui";
	import type { InstallFor } from "../add-from-github.svelte.ts";
	import type { AddModState } from "./add-mod.svelte.ts";

	interface Props {
		model: AddModState;
		mod: RepoModDto;
		canEdit: boolean;
		projectName: string | null;
		oninstall: () => void;
		oncopy: (mod: RepoModDto) => void;
	}
	let { model, mod, canEdit, projectName, oninstall, oncopy }: Props = $props();

	const repo = $derived(model.repo!);
	const owner = $derived(repo.repo.split("/")[0]);
	const code = $derived(model.codeUrl(mod));
	const count = $derived(model.picked.length);
	const forWhom: Array<{ value: InstallFor; label: string; description: string }> = $derived([
		{ value: "me", label: "Just me", description: "only you see what it adds" },
		...(projectName ? [{ value: "project" as const, label: "This project", description: projectName }] : []),
		{ value: "workspace", label: "This workspace", description: "everyone here" },
		{ value: "org", label: "The org", description: "everyone in the org; an org admin installs it" },
	]);
	let updates = $state<"approve" | "auto">("approve"); // ui-state: a choice drawn, only one is offered today
</script>

<div class="flex flex-col gap-5" data-repo-mod-details={mod.id}>
	<header class="flex flex-col gap-1">
		<div class="flex flex-wrap items-baseline gap-2">
			<h2 class="m-0 text-h3 font-semibold">{mod.name}</h2>
			<span class="font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">v{mod.version}</span>
			<span class="flex-1"></span>
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">by <span class="font-semibold text-fg">{owner}</span></span>
		</div>
		{#if mod.description}<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">{mod.description}</p>{/if}
	</header>

	{#if mod.adds.entities.length || mod.adds.components.length || mod.adds.systems.length || mod.adds.actions.length || mod.adds.views.length}
		<div class="flex flex-col gap-2">
			<h3 class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">What it adds</h3>
			<div class="flex flex-wrap gap-1.5">
				{#each mod.adds.entities as e (e)}<Tag>entity {e}</Tag>{/each}
				{#each mod.adds.components as c (c)}<Tag>uses {c}</Tag>{/each}
				{#each mod.adds.systems as s (s)}<Tag>system {s}</Tag>{/each}
				{#each mod.adds.actions as a (a)}<Tag>action {a}</Tag>{/each}
				{#each mod.adds.views as v (v)}<Tag>view {v}</Tag>{/each}
			</div>
		</div>
	{/if}

	<div class="flex flex-col gap-2">
		<h3 class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">It asks for</h3>
		{#if !mod.needs.length && !mod.missing.length && mod.runs && !mod.problems.length}
			<p class="m-0 flex items-center gap-2 text-(length:--text-md)/(--lh)"><Icon name="circle-check" size={16} class="text-ok" />Nothing: it runs with what Yard gives every mod.</p>
		{/if}
		<ul class="m-0 flex list-none flex-col gap-1.5 p-0">
			{#each mod.needs as need (need)}
				<li class="flex items-center gap-2 text-(length:--text-md)/(--lh)">
					<Checkbox checked={!model.without.includes(need)} disabled={!canEdit} label={`Allow ${need}`} onchange={(on) => model.keepNeed(need, on)} />
					<span class="flex min-w-0 flex-1 flex-col"><span>{needLabel(need)}</span><code class="break-all text-(length:--text-sm)/(--lh) text-(--text-2)">{need}</code></span>
					{#if model.without.includes(need)}<span class="text-(length:--text-sm)/(--lh) text-warn">left out</span>{/if}
				</li>
			{/each}
			{#each mod.missing as need (need)}
				<li class="flex items-center gap-2 text-(length:--text-md)/(--lh) text-danger"><Icon name="circle-x" size={16} /><span>Needs <code>{need}</code>, not in this repo or here</span></li>
			{/each}
			{#if !mod.runs}<li class="flex items-center gap-2 text-(length:--text-md)/(--lh) text-danger"><Icon name="circle-x" size={16} />Made for a newer Yard: it installs once Yard updates.</li>{/if}
			{#each mod.problems as p (p.path + p.message)}
				<li class="flex items-center gap-2 text-(length:--text-md)/(--lh) text-danger"><Icon name="circle-alert" size={16} /><span><code>{p.path}</code>: {p.message}</span></li>
			{/each}
		</ul>
		{#if mod.needs.length}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Untick what you do not want it to have: it installs without it. Mods run with only what they ask for.</p>{/if}
	</div>

	<fieldset class="m-0 flex flex-col gap-2 border-0 p-0">
		<legend class="mb-2 p-0 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">Install for</legend>
		{#each forWhom as f (f.value)}
			<RadioCard name="install-for" value={f.value} label={f.label} description={f.description} checked={model.forWhom === f.value} disabled={!canEdit} onselect={() => (model.forWhom = f.value)} />
		{/each}
	</fieldset>

	<fieldset class="m-0 flex flex-col gap-2 border-0 p-0">
		<legend class="mb-2 p-0 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">Updates</legend>
		<RadioCard name="updates" value="approve" label="Tell me about a new version, I approve it" description="Update on the mod's page brings it as a draft to review" checked={updates === "approve"} onselect={() => (updates = "approve")} />
		<RadioCard name="updates" value="auto" label="Fixes by themselves" description="Not yet: every update is reviewed for now" checked={updates === "auto"} disabled onselect={() => (updates = "auto")} />
	</fieldset>

	<div class="flex flex-col gap-2">
		<div class="flex items-baseline justify-between text-(length:--text-sm)/(--lh)">
			<h3 class="m-0 font-semibold text-(--text-2)">Saved in your workspace</h3>
			<code class="text-(--text-2)">.yard/mods.lock</code>
		</div>
		{#if model.lockPreview.length}
			<pre class="m-0 overflow-x-auto rounded-(--r-2) bg-fg px-3 py-2.5 font-mono text-(length:--text-sm)/(--lh) text-bg" data-lock-preview>{model.lockPreview.join("\n")}</pre>
		{:else}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Tick a mod to see the lines the install adds.</p>
		{/if}
	</div>

	<div class="flex flex-wrap items-center gap-2">
		{#if code}<Button variant="secondary" size="sm" href={code} external><Icon name="external-link" size={14} />Read the code</Button>{/if}
		{#if canEdit && !mod.installed}<Button variant="secondary" size="sm" disabled={!!mod.missing.length || !mod.runs || !!mod.problems.length} loading={model.busy === "install" && count === 1 && model.picked[0] === mod.path} onclick={() => oncopy(mod)}>Copy and change</Button>{/if}
		<span class="flex-1"></span>
		{#if canEdit}<Button variant="primary" size="sm" disabled={!count} loading={model.busy === "install"} onclick={oninstall}>Install {count === 1 ? "1 mod" : `${count || ""} mods`}</Button>{/if}
	</div>
</div>
