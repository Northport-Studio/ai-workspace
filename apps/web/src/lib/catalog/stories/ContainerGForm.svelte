<script lang="ts">
	import {
		Composer,
		DangerRow,
		ProjectBranchChoice,
		SelectionChips,
		ShareAccessRow,
		ToggleRow,
		WorktreeChecklist,
		type ComposerAttachment,
		type ProjectBranchKind,
		type WorktreeMode,
		type WorktreeRepo,
	} from "@yard/shared/ui";

	type A = Record<string, any>;
	let p: A = $props();
	const kind = $derived<string>(p.kind ?? "Composer");

	let instr = $state("Add bulk select to the asset grid using the sketch and BulkActionBar. Keep Undo.");
	let specFirst = $state(true);
	let attachments = $state<ComposerAttachment[]>([
		{ id: "a1", name: "notes-1.pdf" },
		{ id: "a2", name: "bulk-select-sketch.png", progress: 0.42 },
	]);
	let chips = $state([
		{ id: "b1", label: "Bulk select sketch" },
		{ id: "b2", label: "northport/atlas" },
		{ id: "b3", label: "BulkActionBar.tsx" },
	]);
	$effect(() => {
		specFirst = p.specFirst ?? true;
	});
	$effect(() => {
		if (p.kind === "SelectionChips" && p.chips === "empty") chips = [];
		else if (p.kind === "SelectionChips") chips = [{ id: "b1", label: "Bulk select sketch" }, { id: "b2", label: "northport/atlas" }, { id: "b3", label: "BulkActionBar.tsx" }];
	});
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

{#if kind === "Composer"}
	<div class="w-[560px] max-w-full">
		<Composer
			variant="start"
			rows={Number(p.rows)}
			value={instr}
			placeholder="What should this project do? e.g. Add bulk select to the asset grid using the sketch and BulkActionBar. Keep Undo."
			attachments={p.withAttachments ? attachments : []}
			oninput={(v) => (instr = v)}
			onsend={() => {}}
			onattach={(files) => (attachments = [...attachments, ...files.map((f, i) => ({ id: `f${Date.now()}-${i}`, name: f.name }))])}
			onremoveattachment={(id) => (attachments = attachments.filter((a) => a.id !== id))}
			commands={[{ name: "attach", summary: "Attach files from this device" }, { name: "model", summary: "Choose the agent and model" }]}
			files={["apps/web/src/users/BulkActionBar.tsx", "apps/web/src/assets/AssetGrid.tsx", "docs/bulk-select.md"]}
			onmention={(path) => (attachments = [...attachments, { id: `m${Date.now()}`, name: path.split("/").pop()! }])}
			modelLabel={p.modelLabel}
			onpickmodel={() => {}}
			dictation={{ listening: !!p.listening, supported: true, ontoggle: () => {} }}
			mode="work"
			{specFirst}
			onspecfirst={(v) => (specFirst = v)}
		/>
	</div>
{:else if kind === "SelectionChips"}
	<SelectionChips {chips} onremove={(id) => (chips = chips.filter((c) => c.id !== id))} />
{:else if kind === "ProjectBranchChoice"}
	<div class="self-start rounded-panel border border-line bg-surface shadow-overlay" style="width: {p.twoWay ? 380 : 360}px">
		{#if p.twoWay}
			<ProjectBranchChoice kinds={["new", "existing"]} defaultBranch={p.defaultBranch} kind={branchKind} branch={pickedBranch} branches={BRANCHES} details={BRANCH_DETAILS} tags={{ "feat/bulk-select": ["PR #412"] }} onkind={(k) => (branchKind = k)} onpick={(b) => (pickedBranch = b)} />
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
	{#if branchNote}<span class="text-small text-fg-muted">{branchNote}</span>{/if}
{:else if kind === "ShareAccessRow"}
	<div class="w-[480px] max-w-full">
		<ShareAccessRow label={p.label}>
			<select value={access} onchange={(e) => (access = e.currentTarget.value)} aria-label="Access for {p.label}" class="rounded-control border border-line-strong bg-surface px-[8px] py-[5px] text-small text-fg">
				<option value="view">Can view</option>
				<option value="edit">Can edit</option>
				<option value="none">No access</option>
			</select>
		</ShareAccessRow>
	</div>
{:else if kind === "ToggleRow"}
	<div class="w-[480px] max-w-full">
		<ToggleRow title={p.title} description={p.description || undefined} checked={on} onchange={(v) => (on = v)} />
	</div>
{:else if kind === "DangerRow"}
	<div class="w-[480px] max-w-full">
		<DangerRow
			title={p.title}
			description={p.description}
			actionLabel={p.actionLabel}
			busy={!!p.busy || acting}
			onaction={() => {
				acting = true;
				setTimeout(() => (acting = false), 900);
			}}
		/>
	</div>
{/if}
