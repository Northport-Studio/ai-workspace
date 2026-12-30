<script lang="ts">
	import { ProjectBranchChoice, ShareAccessRow, WorktreeChecklist, type ProjectBranchKind, type WorktreeMode, type WorktreeRepo } from "@yard/shared/ui";

	type A = Record<string, any>;
	let p: A = $props();
	const kind = $derived<string>(p.kind ?? "ProjectBranchChoice");

	let repos = $state<WorktreeRepo[]>([]);
	$effect(() => {
		repos =
			p.repos === "empty"
				? []
				: [
						{ id: "r1", name: "northport/atlas", checked: true, mode: "worktree", locked: true, note: "from context", branch: "On feat/bulk-select" },
						{ id: "r2", name: "northport/design-system", checked: true, mode: "readonly" },
						{ id: "r3", name: "northport/billing-service", checked: false, mode: "worktree", branch: "New branch from main" },
						{ id: "r4", name: "northport/mobile", checked: false, mode: "worktree", disabled: true, note: "cloning…" },
						{ id: "r5", name: "northport/brand-reference", checked: true, mode: "readonly", readOnly: true },
					];
	});
	const toggleRepo = (id: string) => (repos = repos.map((r) => (r.id === id ? { ...r, checked: !r.checked } : r)));
	const setMode = (id: string, mode: WorktreeMode) => (repos = repos.map((r) => (r.id === id ? { ...r, mode } : r)));
	let branchNote = $state("");

	let branchKind = $state<ProjectBranchKind>("existing");
	let pickedBranch = $state("feat/bulk-select");
	let branchQuery = $state("");
	$effect(() => {
		branchKind = p.branchKind ?? "existing";
		pickedBranch = p.branchKind === "new" ? "" : "feat/bulk-select";
	});
	const BRANCHES = ["feat/bulk-select", "release/2.4", "fix/login-loop", "chore/deps"];
	const BRANCH_DETAILS: Record<string, string> = { "feat/bulk-select": "2 hours ago · Select across pages", "release/2.4": "yesterday · Release notes", "fix/login-loop": "3 days ago · Start on the login loop", "chore/deps": "last week · Bump vite" };

	let access = $state("view");
	let on = $state(true);
	let acting = $state(false);
	$effect(() => {
		access = p.access ?? "view";
	});
	$effect(() => {
		on = !!p.checked;
	});
</script>

{#if kind === "ProjectBranchChoice"}
	<div class="self-start rounded-(--r-3) border border-line bg-(--panel) shadow-overlay" style="width: {p.cards && p.cards !== "none" ? 380 : 360}px">
		{#if p.cards && p.cards !== "none"}
			<ProjectBranchChoice kinds={p.cards === "ask" ? ["readonly"] : ["new", "from", "existing", "readonly"]} defaultBranch={p.defaultBranch} kind={branchKind} branch={pickedBranch} branches={BRANCHES} details={BRANCH_DETAILS} tags={{ "feat/bulk-select": ["PR #412"] }} onkind={(k) => (branchKind = k)} onpick={(b) => (pickedBranch = b)} />
		{:else}
			<ProjectBranchChoice
				defaultBranch={p.defaultBranch}
				kind={branchKind}
				branch={pickedBranch}
				branches={p.branchKind === "new" ? [] : BRANCHES.filter((b) => b.includes(branchQuery.trim()))}
				details={BRANCH_DETAILS}
				query={branchQuery}
				onquery={(v) => (branchQuery = v)}
				onkind={(k) => (branchKind = k)}
				onpick={(b) => (pickedBranch = b)}
			/>
		{/if}
	</div>
{:else if kind === "WorktreeChecklist"}
	<div class="max-w-[560px]">
		<WorktreeChecklist {repos} emptyText="Add a repo block to the workspace to give the project a worktree." ontoggle={toggleRepo} onmode={setMode} onbranch={(id) => (branchNote = `Branch of ${id}`)} />
	</div>
	{#if branchNote}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{branchNote}</span>{/if}
{:else if kind === "ShareAccessRow"}
	<div class="w-[480px] max-w-full">
		<ShareAccessRow label={p.label}>
			<select value={access} onchange={(e) => (access = e.currentTarget.value)} aria-label="Access for {p.label}" class="rounded-(--r-2) border border-line-strong bg-(--panel) px-[8px] py-[5px] text-(length:--text-sm)/(--lh) text-fg">
				<option value="view">Can view</option>
				<option value="edit">Can edit</option>
				<option value="none">No access</option>
			</select>
		</ShareAccessRow>
	</div>
{/if}
