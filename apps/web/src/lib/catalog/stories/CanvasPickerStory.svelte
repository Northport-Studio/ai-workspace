<script lang="ts">
	import { BranchPicker, ReferencePicker, RepoPicker, RepoRefList, REPO_PICKER_CONNECT, REPO_PICKER_CREATE } from "@yard/shared/ui";
	import { allBranches, pickerRepos, refBranches, refIntents, refPulls, referenceOptions } from "./CanvasData.ts";

	let { kind = "BranchPicker", ...a }: { kind?: string; [key: string]: any } = $props();
	const none = () => {};

	// BranchPicker
	let branchQuery = $state("");
	let branchCurrent = $state("main");
	const branches = $derived(a.size === "short" ? ["main", "develop", "feat/bulk-select"] : allBranches);
	const branchMatches = $derived(branches.filter((b) => b.includes(branchQuery.trim().toLowerCase())).sort((x, y) => Number(y === branchCurrent) - Number(x === branchCurrent)));
	const details = { main: "2m ago · tidier repo block (#173)", "release/2.4": "yesterday · bump runner image", "feat/bulk-select": "3h ago · selection state", "feat/audit-trail": "2 days ago · deletion log" };
	const tags = { main: ["default"], "feat/bulk-select": ["PR #176"], "release/2.4": ["in a project"] };

	// RepoRefList
	let refOpen = $state<string | null>("pr:42");

	// ReferencePicker
	let referenceQuery = $state("");
	let referenceActive = $state("b1");
	const refItems = $derived(referenceOptions.filter((i) => i.title.toLowerCase().includes(referenceQuery.trim().toLowerCase())));
	const refShown = $derived(refItems.some((i) => i.id === referenceActive) ? referenceActive : (refItems[0]?.id ?? null));
	const repoFileOptions = [
		{ id: "from", kind: "branch" as const, title: "From the reference clone", meta: "main" },
		{ id: "apps/web/src/lib/library/code-picker.svelte.ts", kind: "code" as const, title: "code-picker.svelte.ts", meta: "apps/web/src/lib/library" },
		{ id: "packages/shared/ui/canvas/ReferencePicker.svelte", kind: "code" as const, title: "ReferencePicker.svelte", meta: "packages/shared/ui/canvas" },
		{ id: "apps/web/src/lib/editor/RichEditor.svelte", kind: "code" as const, title: "RichEditor.svelte", meta: "apps/web/src/lib/editor" },
	];
	const sourceOptions = [
		{ id: "clone", kind: "repo" as const, title: "Reference clone", meta: "main", group: "Checked out" },
		{ id: "wt:bulk-select", kind: "project" as const, title: "Bulk select for assets", meta: "worktree · ctr/bulk-select", group: "Project worktrees" },
		{ id: "ref:release/2.0", kind: "branch" as const, title: "release/2.0", group: "Branches" },
		{ id: "ref:main", kind: "branch" as const, title: "main", group: "Branches" },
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
	const pickerShown = $derived(pickerItems.some((r) => r.id === pickerActive) || pickerActive === REPO_PICKER_CREATE || pickerActive === REPO_PICKER_CONNECT ? pickerActive : (pickerItems[0]?.id ?? REPO_PICKER_CREATE));
	const box = "overflow-hidden rounded-panel border border-line-strong bg-surface shadow-overlay self-start";
</script>

{#if kind === "BranchPicker"}
	<div class="w-[300px] {box}">
		{#if a.state === "loading"}
			<BranchPicker branches={[]} current="main" loading onpick={none} />
		{:else if a.state === "error"}
			<BranchPicker branches={[]} current="main" error="The branches could not be read. The runner did not answer in time." onpick={none} />
		{:else if a.state === "no match"}
			<BranchPicker branches={[]} current="main" searchable query="hotfix" onquery={none} onpick={none} />
		{:else if a.state === "checking out"}
			<BranchPicker branches={branches} current="main" busy="develop" onpick={none} />
		{:else if a.state === "with details"}
			<BranchPicker {branches} current="main" searchable marker="check" hint={null} {details} {tags} onpick={none} />
		{:else}
			<BranchPicker branches={branchMatches} current={branchCurrent} searchable={a.searchable} query={branchQuery} onquery={(v) => (branchQuery = v)} onpick={(b) => (branchCurrent = b)} />
		{/if}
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
{:else if kind === "ReferencePicker"}
	<div class="w-[300px] {box}">
		{#if a.state === "linking"}
			<ReferencePicker items={referenceOptions.slice(3, 5)} query="" activeId="w1" busyId="w1" loading placeholder="Search blocks…" onquery={none} onactive={none} onpick={none} />
		{:else if a.state === "no search"}
			<ReferencePicker search={false} items={referenceOptions.slice(0, 2)} query="" activeId="b2" onquery={none} onactive={none} onpick={none} />
		{:else if a.state === "repository files"}
			<ReferencePicker items={repoFileOptions} query="pick" activeId="apps/web/src/lib/library/code-picker.svelte.ts" placeholder="Search files in ai-workspace…" back="Code from a repository" onback={none} onquery={none} onactive={none} onpick={none} />
		{:else if a.state === "from"}
			<ReferencePicker items={sourceOptions} query="" activeId="clone" placeholder="Branch, tag, commit or worktree…" back="Northport-Studio/ai-workspace" onback={none} onquery={none} onactive={none} onpick={none} />
		{:else if a.state === "lines"}
			<ReferencePicker items={lineOptions} query="12-40" activeId="lines" placeholder="Lines, like 12-40, or Enter for the whole file" back="Northport-Studio/ai-workspace" onback={none} onquery={none} onactive={none} onpick={none} />
		{:else if a.state === "nothing matching"}
			<ReferencePicker items={[]} query="zzz" activeId={null} placeholder="Search repositories…" onquery={none} onactive={none} onpick={none} />
		{:else}
			<ReferencePicker items={refItems} query={referenceQuery} activeId={refShown} placeholder="Search blocks and repositories…" onquery={(v) => (referenceQuery = v)} onactive={(id) => (referenceActive = id)} onpick={(id) => (referenceActive = id)} />
		{/if}
	</div>
{:else if kind === "RepoPicker"}
	<div class="w-[348px] {box}">
		{#if a.state === "adding"}
			<RepoPicker items={pickerRepos.slice(0, 3)} query="" activeId="r2" busyId="r2" canCreate onquery={none} onactive={none} onpick={none} />
		{:else if a.state === "create failed"}
			<RepoPicker items={[]} query="billing-service" activeId={REPO_PICKER_CREATE} canCreate creating newName="billing-service" error="billing-service could not be created. The GitHub app may not create repositories in this organization." onquery={none} onactive={none} onpick={none} />
		{:else if a.state === "loading"}
			<RepoPicker items={[]} query="" loading activeId={null} onquery={none} onactive={none} onpick={none} />
		{:else if a.state === "nothing connected"}
			<RepoPicker items={[]} query="" activeId={REPO_PICKER_CREATE} canCreate canConnect onquery={none} onactive={none} onpick={none} onconnect={none} />
		{:else}
			<RepoPicker
				items={pickerItems}
				query={pickerQuery}
				activeId={pickerShown}
				canCreate
				canConnect
				{creating}
				{newName}
				onquery={(v) => (pickerQuery = v)}
				onactive={(id) => (pickerActive = id)}
				onpick={none}
				oncreateopen={() => {
					creating = true;
					if (pickerItems.length === 0) newName = pickerQuery.trim();
				}}
				oncreateclose={() => (creating = false)}
				onnewname={(v) => (newName = v)}
				oncreate={() => (creating = false)}
				onconnect={none}
			/>
		{/if}
	</div>
{/if}
