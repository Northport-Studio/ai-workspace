<script lang="ts">
	/*
	 * A repository in Files (A13): its name and remote, the branch the workspace has checked out (the ref picker), how
	 * its copy is (cloning, fetching, offline), Fetch, read-only, and the doors to find a file in it (⌘O) or search it
	 * (⌘⇧F). Pane's `.p-inspector`, beside the repository's folder. Stateless: `FilesRepos` hands its fields down.
	 */
	import { Badge, BranchPicker, Button, Icon, IconButton, KeyValue, Progress, Toggle, type Branch, type KeyValueRow } from "@yard/shared/ui";
	import type { WorkspaceRepo } from "./files-repos.svelte.ts";

	interface Props {
		entry: WorkspaceRepo;
		branches: Branch[];
		busy?: boolean;
		/** The caller may change the project (checkout, read-only). */
		canWrite?: boolean;
		onbranch: (name: string) => void;
		onbranches?: () => void;
		onfetch: () => void;
		onreadonly: (readOnly: boolean) => void;
		onfind: () => void;
		onsearch: () => void;
		onclose?: () => void;
	}

	let { entry, branches, busy = false, canWrite = true, onbranch, onbranches, onfetch, onreadonly, onfind, onsearch, onclose }: Props = $props();

	const STATE_WORDS: Record<WorkspaceRepo["state"], string> = { cloning: "Cloning", fetching: "Fetching", ready: "Up to date", error: "Failed", offline: "Offline" };
	const STATE_TONE = { cloning: "accent", fetching: "accent", ready: "success", error: "danger", offline: "neutral" } as const;
	const rows = $derived<KeyValueRow[]>([
		{ key: "Remote", value: entry.repo.fullName, mono: true },
		{ key: "Default", value: entry.repo.defaultBranch, mono: true },
		...(entry.head ? [{ key: "Head", value: entry.head.slice(0, 10), mono: true }] : []),
		{ key: "Folder", value: `repos/${entry.repo.slug}`, mono: true },
		...(entry.checkedAt ? [{ key: "Fetched", value: new Date(entry.checkedAt).toLocaleString() }] : []),
	]);
	const off = $derived(busy || !canWrite || entry.state === "cloning");
</script>

<aside class="p-inspector insp" aria-label="Repository" data-repo-inspector={entry.repo.slug}>
	<div class="sec">
		<div class="head">
			<span class="p-bicon lg" data-type="repo"><Icon name="git-branch" /></span>
			<div class="who">
				<span class="title p-ell">{entry.repo.slug}</span>
				<span class="p-c3 p-sm p-ell">{entry.repo.description ?? entry.repo.fullName}</span>
			</div>
			{#if onclose}<IconButton size={24} label="Close the inspector" onclick={onclose}><Icon name="x" size="sm" /></IconButton>{/if}
		</div>
		<div class="badges">
			<Badge tone={STATE_TONE[entry.state]}>{STATE_WORDS[entry.state]}</Badge>
			{#if entry.repo.private}<Badge>Private</Badge>{/if}
			{#if entry.readOnly}<Badge tone="warning">Read-only</Badge>{/if}
		</div>
		{#if entry.progress}
			<Progress value={entry.progress.percent} label="{entry.progress.phase} {entry.progress.percent}%" />
		{/if}
		{#if entry.error}<span class="p-sm err">{entry.error}</span>{/if}
	</div>

	<div class="sec" data-repo-ref>
		<div class="p-h4">Branch</div>
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="ref" onpointerenter={onbranches} onfocusin={onbranches}>
			<BranchPicker {branches} value={entry.branch} onSelect={(name) => name !== entry.branch && onbranch(name)} disabled={off} />
		</div>
		<span class="p-c3 p-sm">The folder's files are this branch's. Switching checks it out in the project.</span>
	</div>

	<div class="sec">
		<div class="acts">
			<Button size="sm" icon="refresh-cw" loading={busy && entry.state !== "cloning"} disabled={off} onclick={onfetch}>Fetch</Button>
			<Button size="sm" icon="file" onclick={onfind}>Find a file</Button>
			<Button size="sm" icon="search" onclick={onsearch}>Search</Button>
		</div>
		<label class="row">
			<span class="grow">
				<span class="p-sm">Read-only</span>
				<span class="p-c3 p-sm">Agents and people read it; nothing is written to it.</span>
			</span>
			<Toggle checked={entry.readOnly} label="Read-only" disabled={busy || !canWrite} onchange={onreadonly} />
		</label>
	</div>

	<div class="sec">
		<KeyValue {rows} layout="grid" />
	</div>
</aside>

<style>
	.insp {
		overflow: auto;
		min-width: 0;
	}
	.sec {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 12px 14px;
		border-bottom: 1px solid var(--line);
	}
	.head {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.who {
		display: flex;
		flex-direction: column;
		min-width: 0;
		flex: 1;
	}
	.title {
		font-weight: 600;
	}
	.badges,
	.acts {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.grow {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-width: 0;
	}
	.err {
		color: var(--danger-text);
	}
</style>
