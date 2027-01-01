<script lang="ts" module>
	export type DiagnosisFixKind = "wake" | "retry_on" | "retry";
	export interface DiagnosisFix {
		kind: DiagnosisFixKind;
		machineId?: string | null;
	}

	/** The cause in words, for a title. A cause this does not know reads as itself. */
	export const DIAGNOSIS_CAUSE: Record<string, string> = {
		machine_offline: "its machine went offline",
		box_oom: "the box ran out of memory",
		usage_limit: "usage limit reached",
		fails_on_base: "these tests fail on the base branch too",
		timeout: "it ran out of time",
	};
</script>

<script lang="ts">
	// Why a run failed and what would fix it (W42): Pane's danger `.p-alert` with the diagnosis in words and one button
	// per fix: Wake <box>, Retry on <machine>, Retry. Explain asks the agent for more, only when the person clicks it
	// (the host puts the question in Ask). Stateless: `onfix` gets the fix, the host calls the route.
	import Alert from "../feedback/Alert.svelte";
	import Button from "../Button.svelte";

	interface Props {
		/** "SHED Run #1203". */
		run: string;
		cause: string;
		text: string;
		fixes?: DiagnosisFix[];
		/** A machine id's name, for "Retry on <name>" and "Wake <name>". */
		machineName?: (id: string | null | undefined) => string | null;
		/** The machine that ran it, for "Wake <name>". */
		ranOn?: string | null;
		/** The fix being applied: its button shows it is busy and the others wait. */
		busy?: DiagnosisFixKind | null;
		onfix?: (fix: DiagnosisFix) => void;
		onexplain?: () => void;
		ondismiss?: () => void;
		/** The run's page. */
		href?: string;
		bar?: boolean;
		class?: string;
	}

	let { run, cause, text, fixes = [], machineName, ranOn = null, busy = null, onfix, onexplain, ondismiss, href, bar = false, class: klass = "" }: Props = $props();

	const title = $derived(`${run} failed: ${DIAGNOSIS_CAUSE[cause] ?? cause}`);

	function label(f: DiagnosisFix): string {
		if (f.kind === "wake") return ranOn ? `Wake ${ranOn}` : "Wake the box";
		if (f.kind === "retry_on") {
			const name = machineName?.(f.machineId);
			return name ? `Retry on ${name}` : "Retry on another machine";
		}
		return "Retry";
	}
	const ICON = { wake: "zap", retry_on: "arrow-right-left", retry: "rotate-ccw" } as const;
</script>

<Alert tone="danger" {title} {bar} class="y-diag {klass}" data-diagnosis={cause}>
	{text}
	{#snippet action()}
		{#each fixes as f, i (i)}
			<Button variant={i === 0 ? "primary" : "secondary"} size="sm" icon={ICON[f.kind]} loading={busy === f.kind} disabled={!!busy && busy !== f.kind} onclick={() => onfix?.(f)} data-fix={f.kind}>
				{label(f)}
			</Button>
		{/each}
		{#if onexplain}<Button variant="ghost" size="sm" icon="bot" onclick={onexplain}>Explain</Button>{/if}
		{#if href}<Button variant="ghost" size="sm" {href}>Open run</Button>{/if}
		{#if ondismiss}<Button variant="ghost" size="sm" onclick={ondismiss}>Dismiss</Button>{/if}
	{/snippet}
</Alert>

<style>
	/* A narrow column (390) wraps the fixes onto more lines rather than widen the page. */
	:global(.y-diag .p-alert-actions) {
		flex-wrap: wrap;
	}
</style>
