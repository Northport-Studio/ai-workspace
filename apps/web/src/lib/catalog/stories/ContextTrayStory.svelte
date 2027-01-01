<script lang="ts">
	import { ContextTray, type ContextTrayItem } from "@yard/shared/ui";

	interface Props {
		count?: number;
		dragging?: boolean;
	}
	let { count = 3, dragging = false }: Props = $props();

	const ALL: ContextTrayItem[] = [
		{ key: "repo:r1@pr:445", label: "#445", title: "#445 Right-click context menu on canvas blocks", icon: "git-pull-request" },
		{ key: "repo:r1", label: "ai-workspace", title: "Northport-Studio/ai-workspace", icon: "book-marked" },
		{ key: "doc:d1", label: "Release notes", title: "Release notes", icon: "file-text" },
	];
	let removed = $state<string[]>([]);
	const items = $derived(ALL.slice(0, count).filter((item) => !removed.includes(item.key)));
	const noop = () => {};
</script>

<div class="w-[272px] bg-bg py-3">
	<ContextTray {items} {dragging} onremove={(key) => (removed = [...removed, key])} onstart={noop} onattach={noop} onpinall={noop} onclear={() => (removed = ALL.map((item) => item.key))} ongroupdrag={noop} />
	<div class="mx-3 flex h-10 items-center rounded-(--r-2) border border-line-strong px-3 text-(length:--text-md)/(--lh) font-medium text-fg">New project</div>
</div>
