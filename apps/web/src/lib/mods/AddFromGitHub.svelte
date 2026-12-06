<script lang="ts">
	/*
	 * Add mods from GitHub (plan 04): find a repo with the `yard-mod` topic (the org's own first) or type one, see each
	 * mod in it with what it adds and asks for, tick some or all, and install them for the workspace, for me or for the
	 * org. Mods they need from the same repo come along; `.yard/mods.lock` follows.
	 */
	import type { ModRepoDto, ModRepoSearch } from "@yard/shared/contract";
	import { Button, Checkbox, DialogBody, DialogFooter, DialogHeader, Modal, Segmented, Status, Tag, TextField } from "@yard/shared/ui";
	import { api, unwrap } from "#lib/api.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	interface Props {
		workspaceId: string;
		onclose: () => void;
		ondone?: () => void;
	}
	let { workspaceId, onclose, ondone }: Props = $props();

	let query = $state("");
	let found = $state.raw<ModRepoSearch["repos"]>([]);
	let repo = $state.raw<ModRepoDto | null>(null);
	let picked = $state<string[]>([]);
	let forWhom = $state<"workspace" | "me" | "org">("workspace");
	let busy = $state<string | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;

	const path = $derived({ ws: workspaceId });
	const isRepo = (q: string) => /^[\w.-]+\/[\w.-]+$/.test(q.trim());

	async function search(q: string): Promise<void> {
		busy = "search";
		try {
			found = (await unwrap(api.GET("/v1/workspaces/{ws}/mod-repos/search", { params: { path, query: { q } } }))).repos;
		} catch (err) {
			found = [];
			toasts.show((err as Error).message || "GitHub could not be searched.", "error");
		} finally {
			busy = null;
		}
	}

	async function inspect(name: string): Promise<void> {
		busy = `inspect:${name}`;
		try {
			repo = await unwrap(api.POST("/v1/workspaces/{ws}/mod-repos/inspect", { params: { path }, body: { repo: name } }));
			picked = repo.mods.filter((m) => !m.installed && !m.problems.length && !m.missing.length).map((m) => m.path);
		} catch (err) {
			toasts.show((err as Error).message || "That repo could not be read.", "error");
		} finally {
			busy = null;
		}
	}

	async function install(): Promise<void> {
		if (!repo) return;
		busy = "install";
		try {
			const out = await unwrap(api.POST("/v1/workspaces/{ws}/mod-repos/install", { params: { path }, body: { repo: repo.repo, ref: repo.ref, mods: picked, for: forWhom, without: [] } }));
			toasts.show(`Installed ${out.installed.join(", ")}${out.lock.written ? ". .yard/mods.lock is written" : ""}.`);
			ondone?.();
			onclose();
		} catch (err) {
			toasts.show((err as Error).message || "Installing did not work.", "error");
		} finally {
			busy = null;
		}
	}

	const typed = (v: string) => {
		query = v;
		clearTimeout(timer);
		if (!isRepo(v)) timer = setTimeout(() => void search(v.trim()), 300);
	};
	const toggle = (p: string, on: boolean) => (picked = on ? [...picked, p] : picked.filter((x) => x !== p));

	$effect(() => {
		void search("");
		return () => clearTimeout(timer);
	});
</script>

<Modal label="Add from GitHub" width={640} {onclose}>
	<DialogHeader title="Add from GitHub" description="Repos with the yard-mod topic, your org's first. Or type owner/repo." />
	<DialogBody>
		{#if !repo}
			<div class="flex flex-col gap-3" data-add-github>
				<TextField ariaLabel="Search or owner/repo" placeholder="Search, or owner/repo" value={query} autofocus oninput={typed} onenter={() => isRepo(query) && void inspect(query.trim())} />
				{#if isRepo(query)}<Button size="sm" variant="primary" class="w-fit" loading={busy === `inspect:${query.trim()}`} onclick={() => void inspect(query.trim())}>Open {query.trim()}</Button>{/if}
				{#if busy === "search"}<p class="m-0 text-small text-fg-muted">Searching…</p>{:else if !found.length}<p class="m-0 text-small text-fg-muted">No repo with the yard-mod topic matches.</p>{/if}
				<ul class="m-0 flex max-h-80 list-none flex-col divide-y divide-line overflow-y-auto rounded-card border border-line p-0">
					{#each found as r (r.repo)}
						<li>
							<button type="button" class="flex w-full flex-col gap-0.5 px-3 py-2 text-left hover:bg-surface" onclick={() => void inspect(r.repo)}>
								<span class="flex flex-wrap items-center gap-2"><span class="font-semibold">{r.repo}</span>{#if r.org}<Tag>Your org</Tag>{/if}<span class="text-small text-fg-muted">★ {r.stars}</span></span>
								{#if r.description}<span class="text-small text-fg-muted">{r.description}</span>{/if}
							</button>
						</li>
					{/each}
				</ul>
			</div>
		{:else}
			<div class="flex flex-col gap-3" data-repo={repo.repo}>
				<p class="m-0 text-small text-fg-muted">{repo.repo} · {repo.ref} · {repo.sha.slice(0, 7)}</p>
				{#if !repo.mods.length}<p class="m-0 text-body">No mod in this repo: a mod is a folder with a mod.json.</p>{/if}
				<ul class="m-0 flex list-none flex-col gap-2 p-0">
					{#each repo.mods as m (m.path)}
						{@const blocked = !!m.installed || m.problems.length > 0 || m.missing.length > 0 || !m.runs}
						<li class="flex gap-3 rounded-card border border-line p-3" data-repo-mod={m.id}>
							<Checkbox checked={picked.includes(m.path)} disabled={blocked} label={`Install ${m.name}`} onchange={(on) => toggle(m.path, on)} />
							<div class="flex min-w-0 flex-1 flex-col gap-1">
								<span class="flex flex-wrap items-center gap-2"><span class="font-semibold">{m.name}</span><span class="text-small text-fg-muted">{m.version}</span>{#if m.installed}<Status tone="ok" label={`Installed ${m.installed}`} />{/if}</span>
								{#if m.description}<span class="text-small text-fg-muted">{m.description}</span>{/if}
								{#if m.adds.entities.length || m.adds.actions.length}<span class="text-small">Adds {[...m.adds.entities, ...m.adds.actions, ...m.adds.systems].join(", ")}</span>{/if}
								{#if m.needs.length}<span class="text-small text-warn">Asks for {m.needs.join(", ")}</span>{/if}
								{#if m.missing.length}<span class="text-small text-danger">Needs {m.missing.join(", ")}, not in this repo or here</span>{/if}
								{#if !m.runs}<span class="text-small text-danger">Made for a newer Yard</span>{/if}
								{#each m.problems as p (p.path + p.message)}<span class="text-small text-danger"><code>{p.path}</code>: {p.message}</span>{/each}
							</div>
						</li>
					{/each}
				</ul>
				<Segmented items={[{ value: "workspace", label: "This workspace" }, { value: "me", label: "Just me" }, { value: "org", label: "The org" }]} value={forWhom} onchange={(v) => (forWhom = v as typeof forWhom)} size="sm" />
			</div>
		{/if}
	</DialogBody>
	<DialogFooter>
		{#if repo}<Button variant="ghost" size="sm" onclick={() => (repo = null)}>Back</Button>{/if}
		<Button variant="ghost" size="sm" onclick={onclose}>Cancel</Button>
		{#if repo}<Button variant="primary" size="sm" disabled={!picked.length} loading={busy === "install"} onclick={() => void install()}>Install {picked.length || ""}</Button>{/if}
	</DialogFooter>
</Modal>
