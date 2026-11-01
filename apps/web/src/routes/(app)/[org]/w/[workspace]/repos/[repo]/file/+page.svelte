<script lang="ts">
	/* A repository's file in a tab: the address says the file and where it is read (`?path=&at=branch:main&line=`). */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { untrack } from "svelte";
	import RepoFilePage from "#lib/code/RepoFilePage.svelte";
	import { RepoFileState } from "#lib/code/repo-file.svelte.ts";
	import { sourcesOf } from "#lib/code/sources.svelte.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";
	import { useDrag } from "#lib/workspace/drag-context.ts";
	import PageWithChat from "#lib/workspace/PageWithChat.svelte";
	import { sendContext } from "#lib/chat/send-context.ts";

	const session = useSession();
	const drag = useDrag();
	const file = untrack(() => new RepoFileState(session));
	const sources = $derived(sourcesOf(session.workspace!.id));
	$effect(() => sources.use());
	$effect(() => untrack(() => session.setView("repos")));

	const slug = $derived(page.params.repo ?? "");
	const path = $derived(page.url.searchParams.get("path") ?? "");
	const mount = $derived(sources.repos.find((entry) => entry.repo.slug === slug));
	const at = $derived(page.url.searchParams.get("at") || (mount ? `branch:${mount.branch || mount.repo.defaultBranch || "main"}` : ""));
	const line = $derived(Number(page.url.searchParams.get("line")) || 0);

	$effect(() => {
		if (slug && path && at) untrack(() => void file.read(slug, path, at));
	});
	$effect(() => {
		const id = mount?.repo.id;
		if (id) untrack(() => void file.readBranches(id));
	});

	const repoId = $derived(mount?.repo.id ?? slug);
	const name = $derived(mount?.repo.fullName.split("/").pop() ?? slug);
	const fileRef = $derived(path ? { kind: "file" as const, id: `${repoId}:${path}`, label: file.name, repo: { repoId, path } } : null);
	const branchRef = $derived(file.branchName ? { kind: "repo-branch" as const, id: file.branchName, label: file.branchName, repo: { repoId, ref: { type: "branch" as const, name: file.branchName } } } : null);

	function pick(value: string) {
		const url = new URL(page.url.href);
		url.searchParams.set("at", value);
		url.searchParams.delete("line");
		void goto(url, { replaceState: true });
	}

	/** The selected lines as a reference and in words. */
	function offerLines(x: number, y: number) {
		const range = file.lines;
		if (!range) return;
		const label = `${file.name}:${range.from === range.to ? range.from : `${range.from}-${range.to}`}`;
		const count = range.to - range.from + 1;
		const text = file.text.split("\n").slice(range.from - 1, range.to).join("\n");
		const url = new URL(page.url.href);
		url.searchParams.set("at", at);
		url.searchParams.set("line", String(range.from));
		drag.offer({
			ref: { kind: "file-lines", id: `${repoId}:${path}`, label, repo: { repoId, path, lines: { from: range.from, to: range.to } } },
			about: count === 1 ? "this line" : `these ${count} lines`,
			x,
			y,
			quote: `${name}/${path}:${range.from}-${range.to} at ${file.placeLabel}\n\n\`\`\`\n${text}\n\`\`\``,
			link: `${url.pathname}${url.search}`,
		});
	}

	// Monaco keeps the pointer while it selects: the button comes up on the window, not on the page.
	$effect(() => {
		const up = (event: MouseEvent) => {
			const at = document.elementFromPoint(event.clientX, event.clientY);
			if (at?.closest("[data-file-body]")) selected(event);
		};
		window.addEventListener("mouseup", up);
		return () => window.removeEventListener("mouseup", up);
	});

	function selected(event: MouseEvent | KeyboardEvent) {
		// After Monaco has reported what is selected.
		setTimeout(() => {
			if (!file.lines) return drag.closeSelection();
			const point = "clientX" in event ? { x: event.clientX, y: event.clientY + 12 } : { x: 320, y: 200 };
			offerLines(point.x, point.y);
		}, 0);
	}
</script>

<PageWithChat {session} title="Ask about this file" placeholder="Ask about this file, or ask for a change" sendLabel="Ask" chips={path ? [{ id: "file", label: path.split("/").pop() ?? path }] : []} ask={(text) => session.askNewProject(text, { context: mount ? sendContext([{ kind: "file", id: `${mount.repo.id}:${path}`, repoId: mount.repo.id, path, label: path.split("/").pop() ?? path }]) : undefined })}>
<RepoFilePage
	repo={name}
	{path}
	status={file.status}
	error={file.error}
	text={file.text}
	{at}
	placeLabel={file.placeLabel}
	places={file.places}
	{branchRef}
	{fileRef}
	reveal={line ? { line } : null}
	selection={file.lines}
	onpick={pick}
	onselection={(range) => (file.lines = range)}
	onselected={selected}
	onask={() => requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>("[data-chat-composer-area] textarea")?.focus())}
/>
</PageWithChat>
