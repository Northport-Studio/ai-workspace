<script lang="ts">
	/*
	 * ⌘⇧F in Files (A13): search in the contents of the project's files, or of one of its repositories. Results come
	 * grouped by file, each line with the words marked; a line opens its file at that line. Draws a `FileSearch`.
	 */
	import { Banner, DialogBody, DialogHeader, Icon, IconButton, Modal, SearchField, Select, Spinner } from "@yard/shared/ui";
	import type { FileSearch, FindPlace } from "./find.svelte.ts";

	interface Props {
		search: FileSearch;
		/** Where it can look: the project first, then its repositories. */
		places: FindPlace[];
		onopen: (place: FindPlace, path: string, line: number) => void;
	}

	let { search, places, onopen }: Props = $props();

	const key = (p: FindPlace) => (p.scope === "repo" ? `repo:${p.repo}` : "workspace");
	const options = $derived(places.map((p) => ({ value: key(p), label: p.scope === "repo" ? p.name : "This project's files" })));

	/** A line cut into plain and marked pieces. */
	function pieces(text: string, matches: [number, number][]): { text: string; hit: boolean }[] {
		const out: { text: string; hit: boolean }[] = [];
		let at = 0;
		for (const [from, to] of matches) {
			if (from > at) out.push({ text: text.slice(at, from), hit: false });
			out.push({ text: text.slice(from, to), hit: true });
			at = to;
		}
		if (at < text.length) out.push({ text: text.slice(at), hit: false });
		return out;
	}
</script>

{#if search.open}
	<Modal label="Search in files" width={720} height={600} align="top" onclose={() => search.close()} data-files-search="">
		<DialogHeader title="Search in files" />
		<DialogBody>
			<div class="flex min-h-0 flex-1 flex-col gap-2">
				<div class="flex items-center gap-2">
					<div class="min-w-0 flex-1"><SearchField value={search.query} onchange={(q) => search.type(q)} onsubmit={() => void search.run()} placeholder="Search for text" autofocus /></div>
					<IconButton label="Match case" toggle active={search.caseSensitive} onclick={() => search.toggleCase()}><span class="text-(length:--text-sm) font-semibold">Aa</span></IconButton>
					{#if options.length > 1}
						<Select size="sm" label="Where" hideLabel value={key(search.place)} {options} onchange={(v) => search.setPlace(places.find((p) => key(p) === v) ?? places[0]!)} />
					{/if}
				</div>
				{#if search.error}<Banner tone="red">{search.error}</Banner>{/if}
				<div class="flex items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)" aria-live="polite">
					{#if search.loading}<Spinner size={12} />Searching…{:else if search.searched}{search.count} {search.count === 1 ? "line" : "lines"} in {search.results.length} {search.results.length === 1 ? "file" : "files"}{search.truncated ? " (more not shown)" : ""}{/if}
				</div>
				<div class="min-h-0 flex-1 overflow-auto rounded-(--r-2) border border-(--line)" data-search-results>
					{#if search.searched && !search.results.length && !search.loading}
						<p class="p-c3 m-0 p-4">Nothing found for “{search.searched}”.</p>
					{:else if !search.searched}
						<p class="p-c3 m-0 p-4">Type to search every file{search.place.scope === "repo" ? ` of ${search.place.name}` : " of the project"}.</p>
					{/if}
					{#each search.results as file (file.path)}
						<div class="border-b border-(--line) last:border-b-0">
							<div class="sticky top-0 flex items-center gap-2 bg-(--panel) px-3 py-1.5 text-(length:--text-sm)/(--lh)">
								<Icon name="file-text" size={13} class="text-(--text-2)" />
								<span class="font-medium">{file.name}</span>
								<span class="min-w-0 flex-1 truncate text-(--text-2)">{file.dir}</span>
								<span class="p-c3">{file.lines.length}</span>
							</div>
							{#each file.lines as line (line.line)}
								<button type="button" class="flex w-full items-baseline gap-3 px-3 py-1 text-left font-mono text-(length:--text-xs)/(--lh) hover:bg-(--hover)" onclick={() => onopen(search.place, file.path, line.line)}>
									<span class="w-8 shrink-0 text-right text-(--text-2)">{line.line}</span>
									<span class="min-w-0 flex-1 truncate">{#each pieces(line.text, line.matches) as piece, i (i)}{#if piece.hit}<mark class="rounded-(--r-0) bg-(--accent-soft) text-(--accent-text)">{piece.text}</mark>{:else}{piece.text}{/if}{/each}</span>
								</button>
							{/each}
						</div>
					{/each}
				</div>
			</div>
		</DialogBody>
	</Modal>
{/if}
