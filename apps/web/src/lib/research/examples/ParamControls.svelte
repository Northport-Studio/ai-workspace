<script lang="ts">
	/*
	 * An example's params as live controls (the inspector's Parameters): label, control, value on one row. Numbers
	 * are sliders, colours a colour well, booleans a switch, options a select. Stateless: `onchange` sends each move.
	 */
	import { Switch } from "@yard/shared/ui";
	import { formatControl, type ParamControl, type ParamValue } from "./params.ts";

	interface Props {
		controls: ParamControl[];
		onchange: (key: string, value: ParamValue) => void;
		/** A short line under them (a variant fixes some values). */
		note?: string;
	}

	let { controls, onchange, note }: Props = $props();
	const uid = $props.id();

	const fill = (c: Extract<ParamControl, { kind: "slider" }>) => `${((c.value - c.min) / (c.max - c.min || 1)) * 100}%`;
</script>

<div class="params" data-example-params>
	{#each controls as c (c.key)}
		{@const id = `${uid}-${c.key}`}
		<div class="row" data-param={c.key} data-kind={c.kind}>
			<label class="lbl p-ell" for={id}>{c.label}</label>
			{#if c.kind === "slider"}
				<input {id} class="p-range" type="range" min={c.min} max={c.max} step={c.step} value={c.value} style:--v={fill(c)} oninput={(e) => onchange(c.key, Number(e.currentTarget.value))} />
			{:else if c.kind === "color"}
				<input {id} class="well" type="color" value={c.value} oninput={(e) => onchange(c.key, e.currentTarget.value)} />
			{:else if c.kind === "toggle"}
				<span class="ctl"><Switch checked={c.value} label={c.label} onchange={(v) => onchange(c.key, v)} /></span>
			{:else if c.kind === "select"}
				<select {id} class="p-select" value={c.value} onchange={(e) => onchange(c.key, e.currentTarget.value)}>
					{#each c.options as o (o.value)}<option value={o.value}>{o.label}</option>{/each}
				</select>
			{:else}
				<label class="p-input sm"><input {id} value={c.value} oninput={(e) => onchange(c.key, e.currentTarget.value)} /></label>
			{/if}
			<output class="v p-num" for={id}>{c.kind === "color" ? c.value : c.kind === "select" || c.kind === "text" ? "" : formatControl(c)}</output>
		</div>
	{:else}
		<p class="p-c3 p-sm">This example has no parameters.</p>
	{/each}
	{#if note}<p class="p-c3 p-sm">{note}</p>{/if}
</div>

<style>
	.params {
		display: flex;
		flex-direction: column;
		gap: var(--s1);
	}
	.row {
		display: grid;
		grid-template-columns: 96px minmax(0, 1fr) 52px;
		gap: var(--s2);
		align-items: center;
		min-height: var(--row-sm);
		font-size: var(--text-sm);
	}
	.lbl {
		color: var(--text-2);
	}
	.v {
		text-align: right;
		color: var(--text);
		font-family: inherit;
	}
	.row[data-kind="color"] .v {
		font-family: var(--font-mono);
		font-size: var(--text-sm);
		color: var(--text-3);
	}
	.well {
		width: 100%;
		height: 20px;
		padding: 0;
		border: 1px solid var(--line-strong);
		border-radius: var(--r-2);
		background: transparent;
		cursor: pointer;
	}
	.ctl {
		display: inline-flex;
	}
	select {
		width: 100%;
	}
	.row[data-kind="select"],
	.row[data-kind="text"] {
		grid-template-columns: 96px minmax(0, 1fr);
	}
	.row[data-kind="select"] .v,
	.row[data-kind="text"] .v {
		display: none;
	}
</style>
