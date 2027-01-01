<script lang="ts" module>
	export interface MachineGauge {
		/** "Disk", "CPU", "Mem", "Minutes". */
		label: string;
		/** Used, 0 to 100. */
		value: number;
		/** "62%", "410 / 2000". */
		text: string;
	}
</script>

<script lang="ts">
	// A machine on the Runs overview's Machines card (Pane `.p-machine`, W41): its kind, name, where and how it is, and
	// up to two meters. An offline machine is drawn quieter and says so in words.
	import type { Snippet } from "svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import Progress from "../feedback/Progress.svelte";

	interface Props {
		name: string;
		kind?: "computer" | "box" | "web";
		/** Under the name: "Remote · eu-west", "Last seen 3 h ago". */
		detail?: string;
		online?: boolean;
		gauges?: MachineGauge[];
		/** One gauge across both gauge columns (the web runners' "Minutes 212 of 600 min"). */
		wide?: boolean;
		href?: string;
		/** A button in the last column, where a gauge would be (the org home's Wake on an offline computer). Not with `href`. */
		action?: Snippet;
		class?: string;
	}

	let { name, kind = "box", detail, online = true, gauges = [], wide = false, href, action, class: klass = "" }: Props = $props();

	const ICON: Record<"computer" | "box" | "web", IconName> = { computer: "laptop", box: "server", web: "globe" };
	const shown = $derived(gauges.slice(0, 2));
	const tone = (v: number) => (v >= 90 ? "danger" : v >= 75 ? "warning" : "accent");
</script>

<svelte:element this={href ? "a" : "div"} {href} class={cx("p-machine", shown.length < 2 && !(wide && shown.length) && "p-machine-3", !online && "is-off", klass)} data-machine={name}>
	<Icon name={ICON[kind]} class="p-i" />
	<span class="p-machine-name">
		<span><span class="truncate">{name}</span><span class={cx("p-status", online ? "ok" : "idle")} aria-hidden="true"></span>{#if !online}<span class="p-c3">Offline</span>{/if}</span>
		{#if detail}<span>{detail}</span>{/if}
	</span>
	{#each shown as g (g.label)}
		<span class={cx("p-gauge", wide && shown.length === 1 && "y-wide")}><span>{g.label} <b>{g.text}</b></span><Progress value={g.value} tone={tone(g.value)} label="{name} {g.label}" /></span>
	{/each}
	{#if action}<span class="y-action">{@render action()}</span>{/if}
</svelte:element>

<style>
	a.p-machine {
		color: inherit;
		text-decoration: none;
	}
	.y-wide {
		grid-column: span 2;
	}
	.y-action {
		grid-column: -2 / -1;
		justify-self: end;
		display: flex;
	}
</style>
