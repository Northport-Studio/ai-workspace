<script lang="ts">
	import { Picker, PickerNameForm, referenceRows, REPO_CONNECT, REPO_CREATE, repoActions, repoRows, RepoRefList } from "@yard/shared/ui";
	import { pickerRepos, refBranches, refIntents, refPulls, referenceOptions } from "./CanvasData.ts";

	let { kind = "references", ...a }: { kind?: string; [key: string]: any } = $props();
	const none = () => {};

	// RepoRefList
	let refOpen = $state<string | null>("pr:42");

	// ReferencePicker
	let referenceQuery = $state("");
	let referenceActive = $state("b1");
	const refItems = $derived(referenceOptions.filter((i) => i.title.toLowerCase().includes(referenceQuery.trim().toLowerCase())));
	const refShown = $derived(refItems.some((i) => i.id === referenceActive) ? referenceActive : (refItems[0]?.id ?? null));
	const repoFileOptions = [
		{ id: "apps/web/src/lib/library/code-picker.svelte.ts", kind: "code" as const, title: "code-picker.svelte.ts", meta: "apps/web/src/lib/library" },
		{ id: "packages/shared/ui/resource/Picker.svelte", kind: "code" as const, title: "Picker.svelte", meta: "packages/shared/ui/resource" },
		{ id: "apps/web/src/lib/editor/RichEditor.svelte", kind: "code" as const, title: "RichEditor.svelte", meta: "apps/web/src/lib/editor" },
	];
	const lineOptions = [
		{ id: "lines", kind: "code" as const, title: "Lines 12–40", meta: "code-picker.svelte.ts" },
		{ id: "whole", kind: "code" as const, title: "Whole file", meta: "code-picker.svelte.ts" },
	];

	// RepoPicker
	let pickerQuery = $state("");
	let pickerActive = $state("r1");
	let creating = $state(false);
	let newName = $state("");
	const pickerItems = $derived(pickerRepos.filter((r) => `${r.name} ${r.description ?? ""}`.toLowerCase().includes(pickerQuery.trim().toLowerCase())));
	const pickerShown = $derived(pickerItems.some((r) => r.id === pickerActive) || pickerActive === REPO_CREATE || pickerActive === REPO_CONNECT ? pickerActive : (pickerItems[0]?.id ?? REPO_CREATE));
	const box = "overflow-hidden rounded-(--r-3) border border-line-strong bg-(--panel) shadow-overlay self-start";
</script>

{#if kind === "PickerNameForm"}
	<div class="w-[300px] {box}">
		<PickerNameForm label="New folder" value={newName} placeholder="research/interviews" submit="Move" busy={a.busy} hint={a.hint || undefined} cancelButton={a.cancel} oninput={(v) => (newName = v)} onsubmit={none} oncancel={none} />
	</div>
{:else if kind === "RepoRefList"}
	{@const rows = a.noun === "branches" ? refBranches : refPulls}
	<div class="flex max-w-full self-start {box}" style="width:{a.noun === 'branches' ? 380 : 520}px;height:{a.state === 'rows' ? 320 : 140}px">
		<RepoRefList
			noun={a.noun}
			rows={a.state === "rows" ? rows : []}
			intentsOf={refIntents}
			searchable={a.noun === "branches"}
			open={refOpen}
			loading={a.state === "loading"}
			error={a.state === "error" ? "Yard cannot read acme/atlas on GitHub. Connect GitHub under Account." : undefined}
			emptyText={a.state === "empty" ? "No open pull requests." : undefined}
			footnote={a.noun === "branches" ? "A project from a branch gets its own ctr/ branch, starting where this one is." : undefined}
			onopen={(id) => (refOpen = id)}
			onstart={none}
		/>
	</div>
{:else if kind === "references"}
	<div class="w-[300px] {box}">
		{#if a.state === "linking"}
			<Picker inline search label="Matches" items={referenceRows(referenceOptions.slice(3, 5))} query="" onquery={none} onactive={none} activeId="w1" busyId="w1" loading placeholder="Search blocks…" />
		{:else if a.state === "no search"}
			<Picker inline label="Matches" items={referenceRows(referenceOptions.slice(0, 2))} query="" onquery={none} onactive={none} activeId="b2" />
		{:else if a.state === "repository files"}
			<Picker inline search label="Matches" items={referenceRows(repoFileOptions)} query="pick" onquery={none} onactive={none} activeId="apps/web/src/lib/library/code-picker.svelte.ts" placeholder="Search files in ai-workspace…" back="Code from a repository" onback={none} />
		{:else if a.state === "lines"}
			<Picker inline search label="Matches" items={referenceRows(lineOptions)} query="12-40" onquery={none} onactive={none} activeId="lines" placeholder="Lines, like 12-40, or Enter for the whole file" back="Northport-Studio/ai-workspace" onback={none} />
		{:else if a.state === "nothing matching"}
			<Picker inline search label="Matches" items={[]} query="zzz" onquery={none} onactive={none} activeId={null} placeholder="Search repositories…" empty="Nothing matches “zzz”." />
		{:else}
			<Picker inline search label="Matches" items={referenceRows(refItems)} query={referenceQuery} activeId={refShown} placeholder="Search blocks and repositories…" onquery={(v) => (referenceQuery = v)} onactive={(id) => (referenceActive = id)} onchange={(id) => (referenceActive = id)} />
		{/if}
	</div>
{:else if kind === "repositories"}
	<div class="w-[348px] {box}">
		{#if a.state === "adding"}
			<Picker inline search label="Repositories" items={repoRows(pickerRepos.slice(0, 3))} query="" onquery={none} onactive={none} activeId="r2" busyId="r2" count actions={repoActions({ canCreate: true })} />
		{:else if a.state === "create failed"}
			<Picker inline search label="Repositories" items={[]} query="billing-service" onquery={none} onactive={none} activeId={REPO_CREATE} empty="No repository matches “billing-service”." error="billing-service could not be created. The GitHub app may not create repositories in this organization.">
				{#snippet footer()}<PickerNameForm label="Name of the new repository" value="billing-service" submit="Create" mono cancelButton oninput={none} onsubmit={none} oncancel={none} hint="A new private repository on GitHub, added to this board." />{/snippet}
			</Picker>
		{:else if a.state === "loading"}
			<Picker inline search label="Repositories" items={[]} query="" onquery={none} onactive={none} activeId={null} loading loadingText="Loading repositories…" />
		{:else if a.state === "nothing connected"}
			<Picker inline search label="Repositories" items={[]} query="" onquery={none} onactive={none} activeId={REPO_CREATE} actions={repoActions({ canCreate: true, canConnect: true })} empty="No repositories are connected to this organization yet." />
		{:else}
			<Picker
				inline
				search
				label="Repositories"
				items={repoRows(pickerItems)}
				query={pickerQuery}
				activeId={pickerShown}
				count
				placeholder="Search repositories…"
				empty={`No repository matches “${pickerQuery.trim()}”.`}
				actions={repoActions({ canCreate: true, canConnect: true, creating, query: pickerQuery, none: pickerItems.length === 0 })}
				onquery={(v) => (pickerQuery = v)}
				onactive={(id) => (pickerActive = id)}
				onaction={(id) => {
					if (id === REPO_CONNECT) return;
					creating = true;
					if (pickerItems.length === 0) newName = pickerQuery.trim();
				}}
			>
				{#snippet footer()}
					{#if creating}<PickerNameForm label="Name of the new repository" value={newName} placeholder="new-repo-name" submit="Create" mono cancelButton oninput={(v) => (newName = v)} onsubmit={() => (creating = false)} oncancel={() => (creating = false)} />{/if}
				{/snippet}
			</Picker>
		{/if}
	</div>
{/if}
