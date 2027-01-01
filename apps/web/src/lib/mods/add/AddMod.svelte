<script lang="ts">
	/*
	 * Add a mod, as a page (prototype "mod-install"): a bar with Mods › Add a mod and the tabs Find published / From a
	 * GitHub repo / From a folder; under it two columns: the repo's mods to tick on the left, with the mods already
	 * installed from GitHub, and the mod picked on the right (`RepoModDetails`). Logic: `add-mod.svelte.ts`.
	 */
	import { Button, Checkbox, Icon, Segmented, Status, Tag, TextField } from "@yard/shared/ui";
	import { isRepo } from "../add-from-github.svelte.ts";
	import { blockedBecause, type AddModState, type AddTab } from "./add-mod.svelte.ts";
	import RepoModDetails from "./RepoModDetails.svelte";

	interface Props {
		model: AddModState;
		/** Where the Mods page is: `/<org>/w/<workspace>/mods`. */
		modsHref: string;
		canEdit: boolean;
		/** The project's name when the page was opened from one (`?project=`): "This project" installs there. */
		projectName?: string | null;
		/** After an install: back to the Mods page. */
		ondone: () => void;
		/** Copy and change: the mod installed, its editor opened. */
		oncopy: (modId: string) => void;
	}
	let { model, modsHref, canEdit, projectName = null, ondone, oncopy }: Props = $props();

	const tabs: Array<{ value: AddTab; label: string }> = [
		{ value: "published", label: "Find published" },
		{ value: "repo", label: "From a GitHub repo" },
		{ value: "folder", label: "From a folder" },
	];
	const repo = $derived(model.repo);
	const typed = $derived(model.query.trim());

	async function install(): Promise<void> {
		if (await model.install()) ondone();
	}

	async function copy(modId: string, path: string): Promise<void> {
		model.picked = [path];
		if (await model.install()) oncopy(modId);
	}

	$effect(() => model.open());
</script>

<div class="flex min-h-0 min-w-0 flex-1 flex-col" data-view="mod-add">
	<header class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-6 py-3 max-sm:px-4">
		<nav aria-label="Breadcrumb" class="flex items-center gap-2 text-(length:--text-md)/(--lh)">
			<a href={modsHref} class="text-(--text-2) no-underline hover:text-fg">Mods</a>
			<Icon name="chevron-right" size={14} class="text-(--text-2)" />
			<span class="font-semibold" aria-current="page">Add a mod</span>
		</nav>
		<Segmented items={tabs} value={model.tab} role="tabs" size="sm" label="How to add" onchange={(v) => model.setTab(v as AddTab)} />
		<span class="flex-1"></span>
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2) max-lg:hidden">Any GitHub repo with a <code>mod.json</code> is a mod. One repo can hold many.</span>
	</header>

	<div class="min-h-0 flex-1 overflow-y-auto" data-scroll>
		<div class="grid gap-6 px-6 pb-16 pt-4 max-sm:px-4 lg:grid-cols-2">
			<section class="flex min-w-0 flex-col gap-4" aria-label="Mods in the repo">
				{#if model.tab === "folder"}
					<div class="flex flex-col gap-2 rounded-card border border-line p-4" data-add-folder>
						<p class="m-0 font-semibold">From a folder</p>
						<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">A folder with a <code>mod.json</code> in one of your projects' repos is that project's mod already: put it in <code>.yard/mods/&lt;id&gt;/</code> and it shows under Mods there. Picking a folder from this computer is not here yet: Yard installs mods from GitHub, so they have a version and a lock line.</p>
						<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">To start one here, use Make a mod on the Mods page.</p>
					</div>
				{:else if !repo}
					{#if model.tab === "published"}
						<TextField ariaLabel="Search published mods" placeholder="Search repos with the yard-mod topic" value={model.query} oninput={(v) => model.type(v)} onenter={() => isRepo(model.query) && void model.inspect(typed)} />
						<div class="flex items-center justify-between text-(length:--text-sm)/(--lh) text-(--text-2)">
							<span class="font-semibold text-fg">Published mods</span>
							<span>repos with the <code>yard-mod</code> topic, your org's first</span>
						</div>
						{#if model.busy === "search"}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Searching…</p>{:else if !model.found.length}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">No repo with the yard-mod topic matches.</p>{/if}
						<ul class="m-0 flex list-none flex-col gap-2 p-0" data-add-github>
							{#each model.found as r (r.repo)}
								<li>
									<button type="button" class="flex w-full flex-col gap-0.5 rounded-card border border-line px-3 py-2.5 text-left hover:bg-(--hover)" disabled={!!model.busy} onclick={() => void model.inspect(r.repo)}>
										<span class="flex flex-wrap items-center gap-2"><Icon name="book-marked" size={16} class="text-(--text-2)" /><span class="font-semibold">{r.repo}</span>{#if r.org}<Tag>Your org</Tag>{/if}<span class="flex-1"></span><span class="text-(length:--text-sm)/(--lh) text-(--text-2)">★ {r.stars}</span></span>
										{#if r.description}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{r.description}</span>{/if}
									</button>
								</li>
							{/each}
						</ul>
					{:else}
						<div class="flex flex-col gap-2">
							<div class="flex flex-wrap items-end gap-2">
								<div class="min-w-60 flex-1"><TextField label="Repo" placeholder="owner/repo" mono value={model.query} autofocus oninput={(v) => (model.query = v)} onenter={() => void model.openTyped()} /></div>
								<div class="w-44"><TextField label="Version" placeholder="default branch" hint="a tag, branch or commit" mono value={model.ref} oninput={(v) => (model.ref = v)} onenter={() => void model.openTyped()} /></div>
								<Button variant="primary" size="sm" disabled={!isRepo(typed)} loading={model.busy === `inspect:${typed}`} onclick={() => void model.openTyped()}>Open</Button>
							</div>
							<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Public repos open straight away; a private one needs the Yard GitHub App or your GitHub connected.</p>
						</div>
					{/if}
				{:else}
					<div class="flex items-center gap-2 rounded-(--r-2) border border-line px-3 py-2" data-repo={repo.repo}>
						<Icon name="git-branch" size={16} class="text-(--text-2)" />
						<span class="min-w-0 flex-1 truncate font-mono font-semibold">github.com/{repo.repo}</span>
						<span class="border-l border-line pl-2 font-mono text-(length:--text-sm)/(--lh)">{repo.ref}</span>
					</div>
					<div class="flex flex-wrap items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)">
						<span>commit <code>{repo.sha.slice(0, 7)}</code> · pick a tag, a branch or a commit:</span>
						<div class="w-40"><TextField ariaLabel="Tag, branch or commit" placeholder={repo.ref} mono value={model.ref} oninput={(v) => (model.ref = v)} onenter={() => void model.inspect(repo.repo)} /></div>
						<Button variant="ghost" size="sm" loading={model.busy === `inspect:${repo.repo}`} onclick={() => void model.inspect(repo.repo)}>Open</Button>
						<span class="flex-1"></span>
						<Button variant="ghost" size="sm" onclick={() => model.back()}><Icon name="arrow-left" size={14} />Other repo</Button>
					</div>

					<div class="flex items-center justify-between text-(length:--text-sm)/(--lh) text-(--text-2)">
						<span class="font-semibold text-fg">{repo.mods.length} {repo.mods.length === 1 ? "mod" : "mods"} in this repo</span>
						<span>found by their <code>mod.json</code> · pick the ones you want</span>
					</div>
					{#if !repo.mods.length}<p class="m-0 text-(length:--text-md)/(--lh)">No mod in this repo: a mod is a folder with a mod.json.</p>{/if}
					<ul class="m-0 flex list-none flex-col gap-2 p-0">
						{#each repo.mods as m (m.path)}
							{@const blocked = blockedBecause(m)}
							{@const shown = model.current?.path === m.path}
							<li class={["flex gap-3 rounded-card border p-3", shown ? "border-accent-text bg-accent-subtle" : "border-line", blocked && !m.installed && "opacity-60"]} data-repo-mod={m.id}>
								<Checkbox checked={model.picked.includes(m.path)} disabled={!!blocked || !canEdit} label={`Install ${m.name}`} onchange={(on) => model.toggle(m.path, on)} />
								<button type="button" class="flex min-w-0 flex-1 gap-3 text-left" aria-pressed={shown} onclick={() => model.show(m.path)}>
									<span class="flex min-w-0 flex-1 flex-col gap-1">
										<span class="flex flex-wrap items-baseline gap-1.5"><span class="font-semibold">{m.name}</span><span class="font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">· {m.path || "/"}</span></span>
										{#if m.description}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{m.description}</span>{/if}
										{#if m.adds.entities.length || m.adds.systems.length || m.adds.actions.length}
											<span class="flex flex-wrap gap-1">
												{#each m.adds.entities as e (e)}<Tag>entity {e}</Tag>{/each}
												{#each m.adds.systems as s (s)}<Tag>system {s}</Tag>{/each}
												{#if m.adds.actions.length}<Tag>{m.adds.actions.length} {m.adds.actions.length === 1 ? "action" : "actions"}</Tag>{/if}
											</span>
										{/if}
									</span>
									<span class="flex flex-none flex-col items-end gap-1 text-(length:--text-sm)/(--lh) text-(--text-2)">
										<span class="font-mono">v{m.version}</span>
										{#if m.installed}<Status tone="ok" label={`Installed ${m.installed}`} />{:else if blocked}<span class="text-danger">{blocked}</span>{:else if m.needs.length}<span>asks for {m.needs.length}</span>{:else}<span>needs nothing else</span>{/if}
									</span>
								</button>
							</li>
						{/each}
					</ul>
				{/if}

				<div class="flex items-center justify-between pt-2 text-(length:--text-sm)/(--lh)">
					<span class="font-semibold">Installed from GitHub</span>
					<span class="text-(--text-2)">{model.installed.length} {model.installed.length === 1 ? "mod" : "mods"}</span>
				</div>
				{#if !model.installed.length}
					<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Nothing yet. What you install shows here, with its repo and version.</p>
				{:else}
					<ul class="m-0 flex list-none flex-col gap-2 p-0" data-installed-github>
						{#each model.installed as mod (mod.id)}
							<li class="flex items-center gap-3 rounded-card border border-line px-3 py-2.5">
								<span class="flex min-w-0 flex-1 flex-col">
									<a href={`${modsHref}/${mod.id}`} class="font-semibold text-fg no-underline hover:underline">{mod.name}</a>
									<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{mod.origin!.repo}{mod.origin!.path ? `/${mod.origin!.path}` : ""} · v{mod.version} · {mod.origin!.sha.slice(0, 7)}</span>
								</span>
								{#if canEdit}<Button variant="secondary" size="sm" loading={model.updating === mod.id} onclick={() => void model.update(mod)}>Update</Button>{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</section>

			<section class="flex min-w-0 flex-col gap-5" aria-label="The mod picked">
				{#if model.current && repo}
					<RepoModDetails {model} mod={model.current} {canEdit} {projectName} oninstall={() => void install()} oncopy={(m) => void copy(m.id, m.path)} />
				{:else if model.tab === "folder"}
					<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">Add a mod from GitHub with the other two tabs.</p>
				{:else}
					<div class="flex flex-col gap-2 rounded-card border border-dashed border-line p-6 text-center">
						<p class="m-0 font-semibold">Pick a repo</p>
						<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">Its mods show on the left; the one you pick shows here: what it adds, what it asks for, who it is for, and the lock line it writes.</p>
					</div>
				{/if}
			</section>
		</div>
	</div>
</div>
