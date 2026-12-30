<script lang="ts">
	/* The changed files of a selection as a directory tree, with +/- counts per file and folder. */
	import { cx, DragHandle, Icon, resourceDrag } from "@yard/shared/ui";
	import type { EntityRef } from "@yard/shared/entity";
	import type { GitFileChange } from "./git.svelte.ts";

	interface Props {
		files: GitFileChange[];
		onselect: (path: string) => void;
		/** What a file is as a reference: it then drags. */
		fileRef?: (path: string) => EntityRef;
	}
	let { files, onselect, fileRef }: Props = $props();

	interface Row {
		key: string;
		depth: number;
		name: string;
		dir: boolean;
		path: string;
		status?: string;
		additions: number;
		deletions: number;
	}

	let closed = $state(new Set<string>()); // ui-state: the folders folded shut

	const rows = $derived.by(() => {
		interface Node {
			name: string;
			path: string;
			children: Map<string, Node>;
			file?: GitFileChange;
		}
		const root: Node = { name: "", path: "", children: new Map() };
		for (const file of files) {
			let node = root;
			let at = "";
			for (const part of file.path.split("/")) {
				at = at ? `${at}/${part}` : part;
				let next = node.children.get(part);
				if (!next) node.children.set(part, (next = { name: part, path: at, children: new Map() }));
				node = next;
			}
			node.file = file;
		}
		const totals = (node: Node): [number, number] => {
			if (node.file) return [node.file.additions, node.file.deletions];
			let a = 0;
			let d = 0;
			for (const child of node.children.values()) {
				const [ca, cd] = totals(child);
				a += ca;
				d += cd;
			}
			return [a, d];
		};
		const out: Row[] = [];
		const walk = (node: Node, depth: number) => {
			const sorted = [...node.children.values()].sort((a, b) => Number(!!a.file) - Number(!!b.file) || a.name.localeCompare(b.name));
			for (const child of sorted) {
				// Folders holding a single folder are shown as one row: a/b/c.
				let shown = child;
				let name = child.name;
				while (!shown.file && shown.children.size === 1) {
					const only = [...shown.children.values()][0]!;
					if (only.file) break;
					shown = only;
					name += `/${only.name}`;
				}
				const [additions, deletions] = totals(shown);
				const dir = !shown.file;
				out.push({ key: shown.path, depth, name, dir, path: shown.path, status: shown.file?.status, additions, deletions });
				if (dir && !closed.has(shown.path)) walk(shown, depth + 1);
			}
		};
		walk(root, 0);
		return out;
	});

	function toggle(path: string) {
		const next = new Set(closed);
		if (!next.delete(path)) next.add(path);
		closed = next;
	}
</script>

<div class="flex flex-col" data-changed-tree>
	{#each rows as row (row.key)}
		<button
			type="button"
			class="group relative flex w-full items-center gap-[6px] rounded-(--r-2) border-0 bg-transparent py-[3px] pr-[6px] text-left text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover)"
			style:padding-left={`${6 + row.depth * 12}px`}
			data-tree-row={row.path}
			{...!row.dir && fileRef ? resourceDrag(fileRef(row.path)) : {}}
			onclick={() => (row.dir ? toggle(row.path) : onselect(row.path))}
		>
			{#if !row.dir && fileRef}<DragHandle />{/if}
			<Icon name={row.dir ? (closed.has(row.path) ? "chevron-right" : "chevron-down") : "file"} size={14} class="flex-none text-(--text-2)" />
			<span class={cx("min-w-0 flex-1 truncate", row.dir && "font-medium")}>{row.name}</span>
			{#if row.additions}<span class="flex-none text-ok-text">+{row.additions}</span>{/if}
			{#if row.deletions}<span class="flex-none text-danger-text">−{row.deletions}</span>{/if}
		</button>
	{/each}
</div>
