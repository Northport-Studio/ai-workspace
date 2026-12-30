<script lang="ts">
	import { Button, PageHeader, Segmented, Toggle } from "@yard/shared/ui";

	interface Props {
		/** The runner's last log lines (JSON lines, keys and tokens taken out), oldest first. */
		lines: string[];
		follow: boolean;
		copied: boolean;
		onfollow: (on: boolean) => void;
		onrefresh: () => void;
		oncopy: () => void;
	}
	let { lines, follow, copied, onfollow, onrefresh, oncopy }: Props = $props();

	let filter = $state<"all" | "problems">("all");
	const FILTERS = [
		{ value: "all", label: "All" },
		{ value: "problems", label: "Warnings and errors" },
	];

	interface Line {
		time: string;
		level: string;
		text: string;
	}

	/** `{"t":…,"level":…,"tag":…,…}` as "09:41:02 warn box_memory_high workspaceId=… percent=82"; other lines as they are. */
	function parse(raw: string): Line {
		try {
			const o = JSON.parse(raw) as Record<string, unknown>;
			const { t, level, tag, ...rest } = o;
			const time = typeof t === "string" ? new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";
			const fields = Object.entries(rest)
				.map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
				.join(" ");
			return { time, level: typeof level === "string" ? level : "info", text: [tag, fields].filter(Boolean).join(" ") };
		} catch {
			return { time: "", level: /error|failed/i.test(raw) ? "error" : "info", text: raw };
		}
	}

	const shown = $derived(lines.map(parse).filter((l) => filter === "all" || l.level === "warn" || l.level === "error"));
	const TONE: Record<string, string> = { warn: "text-warn-text", error: "text-danger-text" };
</script>

<section class="flex flex-col gap-4" data-screen="logs">
	<PageHeader title="Logs" description="What Yard wrote on this computer, newest last; keys and tokens are taken out.">
		{#snippet action()}
			<span class="flex gap-2">
				<Button variant="ghost" onclick={onrefresh}>Refresh</Button>
				<Button onclick={oncopy}>{copied ? "Copied" : "Copy for support"}</Button>
			</span>
		{/snippet}
	</PageHeader>
	<div class="flex flex-wrap items-center gap-3">
		<Segmented items={FILTERS} value={filter} onchange={(v: string) => (filter = v as "all" | "problems")} role="radio" label="Which lines" />
		<span class="flex-1"></span>
		<Toggle checked={follow} label="Follow" onchange={onfollow} />
		<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Follow</span>
	</div>
	<div class="max-h-[60vh] overflow-auto rounded-xl border border-line bg-(--panel) p-3 font-mono text-(length:--text-sm)/(--lh)" data-log-lines>
		{#each shown as l, i (i)}
			<p class="m-0 whitespace-pre-wrap break-all py-0.5"><span class="text-(--text-2)">{l.time}</span> <span class={TONE[l.level] ?? "text-(--text-2)"}>{l.level}</span> {l.text}</p>
		{:else}
			<p class="m-0 text-(--text-2)">{lines.length ? "No warnings or errors in the last lines." : "Nothing logged yet. Yard writes here once it has started on this computer."}</p>
		{/each}
	</div>
	<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">The same log as <code class="font-mono">yard runner service logs -f</code> in a terminal. Keys and tokens are taken out.</p>
</section>
