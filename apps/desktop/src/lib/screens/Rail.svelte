<script lang="ts">
	// The window's rail: "Yard" (the web app, in its own webview the shell places next to the rail) and "This computer"
	// (the runner screens). Each keeps its state while the other is shown.
	import { Icon, Logo } from "@yard/shared/ui";

	interface Props {
		view: "yard" | "computer";
		/** The runner's own state, as the dot under "This computer". */
		tone: "ok" | "warn" | "danger" | "neutral";
		onview: (view: "yard" | "computer") => void;
	}
	let { view, tone, onview }: Props = $props();
	const dot = $derived({ ok: "bg-ok", warn: "bg-warn", danger: "bg-danger", neutral: "bg-fg-muted" }[tone]);
</script>

<nav class="flex w-[76px] shrink-0 flex-col items-stretch gap-1 border-r border-line bg-bg-subtle p-2" aria-label="Yard or this computer" data-rail>
	<button
		type="button"
		class="flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-tiny {view === 'yard' ? 'bg-surface-active font-semibold text-fg' : 'text-fg-muted hover:bg-surface-hover hover:text-fg'}"
		aria-current={view === "yard" ? "page" : undefined}
		onclick={() => onview("yard")}
		data-rail-yard
	>
		<Logo markOnly size={20} />
		<span>Yard</span>
	</button>
	<button
		type="button"
		class="relative flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-center text-tiny {view === 'computer' ? 'bg-surface-active font-semibold text-fg' : 'text-fg-muted hover:bg-surface-hover hover:text-fg'}"
		aria-current={view === "computer" ? "page" : undefined}
		onclick={() => onview("computer")}
		data-rail-computer
	>
		<Icon name="monitor" size={20} />
		<span>This computer</span>
		<span class="absolute top-1.5 right-3 size-2 rounded-full {dot}" aria-hidden="true"></span>
	</button>
</nav>
