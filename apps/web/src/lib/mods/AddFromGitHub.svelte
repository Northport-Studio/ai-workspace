<script lang="ts">
	/*
	 * Add mods from GitHub (plan 04): find a repo with the `yard-mod` topic (the org's own first) or type one, see each
	 * mod in it with what it adds and asks for, tick some or all, and install them for the workspace, for me or for the
	 * org. Mods they need from the same repo come along; `.yard/mods.lock` follows. Logic: `add-from-github.svelte.ts`.
	 */
	import { Button, Checkbox, DialogBody, DialogFooter, DialogHeader, Modal, Segmented, Status, Tag, TextField } from "@yard/shared/ui";
	import { needLabel } from "@yard/shared/mod";
	import { isRepo, type AddFromGitHubState, type InstallFor } from "./add-from-github.svelte.ts";

	interface Props {
		/** The search, the repo opened and what is ticked: made by the page each time the dialog opens. */
		model: AddFromGitHubState;
		onclose: () => void;
		ondone?: () => void;
	}
	let { model, onclose, ondone }: Props = $props();

	async function install(): Promise<void> {
		if (!(await model.install())) return;
		ondone?.();
		onclose();
	}

	$effect(() => model.open());
</script>

<Modal label="Add from GitHub" width={640} {onclose}>
	<DialogHeader title="Add from GitHub" description="Repos with the yard-mod topic, your org's first. Or type owner/repo." />
	<DialogBody>
		{#if !model.repo}
			<div class="flex flex-col gap-3" data-add-github>
				<TextField ariaLabel="Search or owner/repo" placeholder="Search, or owner/repo" value={model.query} autofocus oninput={(v) => model.type(v)} onenter={() => isRepo(model.query) && void model.inspect(model.query.trim())} />
				{#if isRepo(model.query)}<Button size="sm" variant="primary" class="w-fit" loading={model.busy === `inspect:${model.query.trim()}`} onclick={() => void model.inspect(model.query.trim())}>Open {model.query.trim()}</Button>{/if}
				{#if model.busy === "search"}<p class="m-0 text-small text-fg-muted">Searching…</p>{:else if !model.found.length}<p class="m-0 text-small text-fg-muted">No repo with the yard-mod topic matches.</p>{/if}
				<ul class="m-0 flex max-h-80 list-none flex-col divide-y divide-line overflow-y-auto rounded-card border border-line p-0">
					{#each model.found as r (r.repo)}
						<li>
							<button type="button" class="flex w-full flex-col gap-0.5 px-3 py-2 text-left hover:bg-surface" onclick={() => void model.inspect(r.repo)}>
								<span class="flex flex-wrap items-center gap-2"><span class="font-semibold">{r.repo}</span>{#if r.org}<Tag>Your org</Tag>{/if}<span class="text-small text-fg-muted">★ {r.stars}</span></span>
								{#if r.description}<span class="text-small text-fg-muted">{r.description}</span>{/if}
							</button>
						</li>
					{/each}
				</ul>
			</div>
		{:else}
			{@const repo = model.repo}
			<div class="flex flex-col gap-3" data-repo={repo.repo}>
				<p class="m-0 text-small text-fg-muted">{repo.repo} · {repo.ref} · {repo.sha.slice(0, 7)}</p>
				{#if !repo.mods.length}<p class="m-0 text-body">No mod in this repo: a mod is a folder with a mod.json.</p>{/if}
				<ul class="m-0 flex list-none flex-col gap-2 p-0">
					{#each repo.mods as m (m.path)}
						{@const blocked = !!m.installed || m.problems.length > 0 || m.missing.length > 0 || !m.runs}
						<li class="flex gap-3 rounded-card border border-line p-3" data-repo-mod={m.id}>
							<Checkbox checked={model.picked.includes(m.path)} disabled={blocked} label={`Install ${m.name}`} onchange={(on) => model.toggle(m.path, on)} />
							<div class="flex min-w-0 flex-1 flex-col gap-1">
								<span class="flex flex-wrap items-center gap-2"><span class="font-semibold">{m.name}</span><span class="text-small text-fg-muted">{m.version}</span>{#if m.installed}<Status tone="ok" label={`Installed ${m.installed}`} />{/if}</span>
								{#if m.description}<span class="text-small text-fg-muted">{m.description}</span>{/if}
								{#if m.adds.entities.length || m.adds.actions.length}<span class="text-small">Adds {[...m.adds.entities, ...m.adds.actions, ...m.adds.systems].join(", ")}</span>{/if}
								{#if m.needs.length}<span class="text-small text-warn">Asks for: {m.needs.map(needLabel).join(" · ")}</span>{/if}
								{#if m.missing.length}<span class="text-small text-danger">Needs {m.missing.join(", ")}, not in this repo or here</span>{/if}
								{#if !m.runs}<span class="text-small text-danger">Made for a newer Yard</span>{/if}
								{#each m.problems as p (p.path + p.message)}<span class="text-small text-danger"><code>{p.path}</code>: {p.message}</span>{/each}
							</div>
						</li>
					{/each}
				</ul>
				<Segmented items={[{ value: "workspace", label: "This workspace" }, { value: "me", label: "Just me" }, { value: "org", label: "The org" }]} value={model.forWhom} onchange={(v) => (model.forWhom = v as InstallFor)} size="sm" />
			</div>
		{/if}
	</DialogBody>
	<DialogFooter>
		{#if model.repo}<Button variant="ghost" size="sm" onclick={() => model.back()}>Back</Button>{/if}
		<Button variant="ghost" size="sm" onclick={onclose}>Cancel</Button>
		{#if model.repo}<Button variant="primary" size="sm" disabled={!model.picked.length} loading={model.busy === "install"} onclick={() => void install()}>Install {model.picked.length || ""}</Button>{/if}
	</DialogFooter>
</Modal>
