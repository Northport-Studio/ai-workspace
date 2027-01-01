<script lang="ts">
	import { Tabs, type TabsItem, type TabsVariant } from "@yard/shared/ui";

	let { variant = "pill", closable = false, add = false, layout = "" }: { variant?: TabsVariant; closable?: boolean; add?: boolean; layout?: "" | "rail" | "strip" | "auto" } = $props();

	const WORK: TabsItem[] = [
		{ value: "changes", label: "Changes", icon: "git-branch", diff: { additions: 1240, deletions: 34 } },
		{ value: "context", label: "Context", icon: "paperclip", count: 4 },
		{ value: "files", label: "Files", icon: "folder" },
		{ value: "apps", label: "Apps", icon: "globe", status: { label: "Partial", tone: "warn", title: "1 of 2 running · web is building" } },
		{ value: "terminal", label: "Terminal", icon: "square-terminal" },
		{ value: "crew", label: "Crew", icon: "users", count: 3 },
	];
	const OPEN: TabsItem[] = [
		{ value: "p", ref: { kind: "project", id: "p1", label: "Resumable uploads" } },
		{ value: "d", ref: { kind: "doc", id: "d1", label: "Upload limits" } },
		{ value: "f", ref: { kind: "file", id: "src/uploads.ts", label: "uploads.ts" } },
		{ value: "q", preview: true, ref: { kind: "project", id: "p2", label: "Sign-in dialog" } },
	];
	const base = $derived(variant === "strip" ? OPEN : WORK);
	let value = $state("");
	let closed = $state<string[]>([]);
	const items = $derived(base.filter((item) => !closed.includes(item.value)).map((item) => ({ ...item, closable })));
	const current = $derived(items.some((item) => item.value === value) ? value : (items[0]?.value ?? ""));
</script>

<Tabs {variant} layout={layout || undefined} {items} value={current} label="Example tabs" onchange={(next) => (value = next)} onclose={(gone) => (closed = [...closed, gone])} onadd={add ? () => (closed = []) : undefined} />
