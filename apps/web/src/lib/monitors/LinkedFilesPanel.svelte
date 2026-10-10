<script lang="ts">
	/*
	 * "Linked files" of one monitor: the repository files it was written from, "Link a file" with a picker over the
	 * workspace's repositories, and unlink per row. The list itself is `LinkedFiles`.
	 */
	import type { MonitorSource } from "@yard/shared/contract";
	import { LinkedFiles, ReferencePicker, type ReferencePickerItem } from "@yard/shared/ui";
	import { api, unwrap } from "#lib/api.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { sourcesCount } from "./draft-text.ts";
	import type { DraftKind, WorkspaceMonitors } from "./store.svelte.ts";

	interface Props {
		store: WorkspaceMonitors;
		kind: DraftKind;
		id: string;
		sources: readonly MonitorSource[];
		canEdit: boolean;
		toast: (text: string, tone?: "error") => void;
	}

	let { store, kind, id, sources, canEdit, toast }: Props = $props();

	let picking = $state(false);
	let query = $state("");
	let activeId = $state<string | null>(null);
	let loading = $state(false);
	let busyId = $state<string | null>(null);
	let unlinking = $state<string | null>(null);
	let note = $state<string | null>(null);
	/** Every file of every repository of the workspace, read when the picker first opens. */
	let files = $state.raw<{ id: string; repoId: string; repo: string; path: string }[] | null>(null);

	const linked = $derived(new Set(sources.map((source) => `${source.repoId}:${source.path}`)));
	const items = $derived.by((): ReferencePickerItem[] => {
		const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
		return (files ?? [])
			.filter((file) => !linked.has(file.id) && words.every((word) => file.path.toLowerCase().includes(word) || file.repo.toLowerCase().includes(word)))
			.slice(0, 60)
			.map((file) => ({ id: file.id, kind: "file", title: file.path, group: file.repo }));
	});

	async function open() {
		picking = !picking;
		if (!picking || files) return;
		loading = true;
		try {
			const ws = store.workspaceId;
			const { repos } = await unwrap(api.GET("/v1/workspaces/{ws}/repos", { params: { path: { ws } } }));
			const lists = await Promise.all(
				repos.map(async (item) => {
					try {
						const list = await unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws }, query: { scope: "repo", repo: item.repo.slug } } }));
						return list.files.map((path: string) => ({ id: `${item.repo.id}:${path}`, repoId: item.repo.id, repo: item.repo.fullName, path }));
					} catch {
						return [];
					}
				}),
			);
			files = lists.flat();
		} catch (err) {
			toast(`The repositories could not be read: ${(err as Error).message}`, "error");
			picking = false;
		} finally {
			loading = false;
		}
	}

	async function pick(fileId: string) {
		const file = files?.find((item) => item.id === fileId);
		if (!file || busyId) return;
		busyId = fileId;
		try {
			note = (await store.linkSource(kind, id, file.repoId, file.path)).note;
			picking = false;
			query = "";
		} catch (err) {
			toast(`The file was not linked: ${(err as Error).message}`, "error");
		} finally {
			busyId = null;
		}
	}

	async function unlink(sourceId: string) {
		unlinking = sourceId;
		try {
			note = (await store.unlinkSource(kind, id, sourceId)).note;
		} catch (err) {
			toast(`The file was not unlinked: ${(err as Error).message}`, "error");
		} finally {
			unlinking = null;
		}
	}

	const rows = $derived(
		sources.map((source) => ({
			id: source.id,
			path: source.path,
			repo: source.repoFullName,
			changed: source.changed,
			gone: source.gone,
			by: source.changed && source.commit ? [source.commit.author ? `by ${source.commit.author}` : "", `in ${source.commit.sha.slice(0, 7)}`].filter(Boolean).join(" ") : undefined,
			when: source.changed && source.commit?.at ? relativeTime(source.commit.at) : undefined,
			commitUrl: source.commit?.url ?? null,
		})),
	);
</script>

<LinkedFiles files={rows} summary={sourcesCount(sources)} {note} {canEdit} busyId={unlinking} onlink={() => void open()} onunlink={(sourceId) => void unlink(sourceId)} picker={picking ? picker : undefined} />

{#snippet picker()}
	<div class="p-2" data-link-file-picker>
		<ReferencePicker {items} {query} {activeId} {loading} {busyId} placeholder="Find a file in a repository" empty={files?.length ? "No file matches." : "This workspace has no repository files to link."} onquery={(value) => ((query = value), (activeId = null))} onactive={(value) => (activeId = value)} onpick={(value) => void pick(value)} onclose={() => (picking = false)} />
	</div>
{/snippet}
