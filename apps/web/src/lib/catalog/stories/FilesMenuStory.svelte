<script lang="ts">
	import { Button, FilesViewMenu, RepoMenu } from "@yard/shared/ui";

	let {
		kind = "RepoMenu",
		open = false,
		row = "repo",
		canEdit = true,
		showHidden = false,
		tone = "paper",
	}: { kind?: string; open?: boolean; row?: string; canEdit?: boolean; showHidden?: boolean; tone?: "dark" | "paper" } = $props();

	let last = $state("");
	let shown = $state(false);
	let anchor = $state<HTMLElement | null>(null);
	let hidden = $state(false);
	$effect(() => {
		shown = open;
	});
	$effect(() => {
		hidden = showHidden;
	});

	const ROWS: Record<string, { name: string; repo: boolean; dir: boolean; path: string }> = {
		repo: { name: "acme/storefront", repo: true, dir: true, path: "" },
		folder: { name: "src", repo: false, dir: true, path: "/tree/main/src" },
		file: { name: "README.md", repo: false, dir: false, path: "/blob/main/README.md" },
	};
	const current = $derived(ROWS[row] ?? ROWS.repo!);
	const close = () => (shown = false);
</script>

<div class="flex flex-col items-start gap-3">
	{#if kind === "FilesViewMenu"}
		<div class={["flex w-[260px] items-center justify-between rounded-(--r-3) border border-line px-3 py-1", tone === "paper" ? "bg-(--panel)" : "bg-bg"]}>
			<span class="text-(length:--text-sm)/(--lh) font-bold text-fg">Files</span>
			<FilesViewMenu {tone} showHidden={hidden} onshowhiddenchange={(value) => ((hidden = value), (last = value ? "show hidden files" : "hide hidden files"))} />
		</div>
	{:else}
		<span bind:this={anchor} class="inline-flex"><Button variant="secondary" onclick={() => (shown = !shown)}>Actions for {current.name}</Button></span>
		{#if shown}
			<RepoMenu
				name={current.name}
				repo={current.repo}
				dir={current.dir}
				githubUrl={`https://github.com/acme/storefront${current.path}`}
				{anchor}
				oncopy={() => ((last = `copy ${current.name}`), close())}
				onadd={canEdit ? () => ((last = `add ${current.name} to the canvas`), close()) : undefined}
				onremove={canEdit ? () => ((last = `remove ${current.name}`), close()) : undefined}
				onclose={close}
			/>
		{/if}
	{/if}
	{#if last}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{last}</span>{/if}
</div>
