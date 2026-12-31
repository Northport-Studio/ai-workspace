<!--
	The integrations agents built, one row each (round 3): its kind tile, its name with the project it lives in and a
	capability line (what it signs in with, the secrets it reads), the prompt it was made from with who made it and
	when, its version, how its tests went (`8 of 8`, `1 of 6`, `2 flaky`, `writing`) and a ⋯ menu: Open script, Run
	tests, Ask to change, Versions. A row opens in the detail card below; ↑↓ move the selection. A failed build shows
	why under the name. Stateless: rows and callbacks come from the page. On a phone the prompt and version fold under
	the name.
-->
<script lang="ts">
	import { goto } from "$app/navigation";
	import type { BuiltIntegration } from "@yard/shared/contract";
	import { Icon, Menu, MenuDivider, MenuItem } from "@yard/shared/ui";
	import { capabilityOf, madeByText, testsLabel } from "./built.ts";

	interface Props {
		integrations: BuiltIntegration[];
		/** The project it lives in: name and dot hue. */
		project: (id: string) => { name: string; hue: number | null };
		loginName: (id: string) => string | null;
		memberName: (id: string) => string | null;
		scriptHref: (i: BuiltIntegration) => string | null;
		selected: string | null;
		busy: string | null;
		compact?: boolean;
		onSelect: (id: string) => void;
		onTest: (id: string) => void;
		onAsk: (id: string) => void;
		onVersions: (id: string) => void;
	}
	const { integrations, project, loginName, memberName, scriptHref, selected, busy, compact = false, onSelect, onTest, onAsk, onVersions }: Props = $props();
	const MARK = { ok: "✓", bad: "✗", warn: "⚠", muted: "" } as const;

	// ui-state: the row whose ⋯ menu is open, and its button
	let menuFor = $state<BuiltIntegration | null>(null);
	let menuAnchor = $state<HTMLElement | null>(null); // ui-state: the ⋯ button the menu hangs from

	function key(e: KeyboardEvent) {
		if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
		e.preventDefault();
		const at = integrations.findIndex((i) => i.id === selected);
		const next = integrations[Math.min(integrations.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)))];
		if (next) onSelect(next.id);
	}
</script>

<div class="p-card wrap">
	<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
	<table class="p-table tall" data-selectable tabindex="0" aria-label="Integrations" onkeydown={key} data-integrations-table>
		{#if compact}
			<colgroup><col /><col style="width:44px" /></colgroup>
		{:else}
			<colgroup><col /><col /><col style="width:72px" /><col style="width:104px" /><col style="width:44px" /></colgroup>
			<thead>
				<tr><th>Integration</th><th>Made from</th><th>Version</th><th>Tests</th><th><span class="p-sr-only">Actions</span></th></tr>
			</thead>
		{/if}
		<tbody>
			{#each integrations as i (i.id)}
				{@const tests = testsLabel(i)}
				{@const p = project(i.projectId)}
				<tr class:is-selected={i.id === selected} aria-selected={i.id === selected} onclick={() => onSelect(i.id)} data-integration-row={i.id}>
					<td>
						<div class="name">
							<span class="p-kind k-http" aria-hidden="true"><Icon name="plug" size="sm" /></span>
							<div class="p-cellstack">
								<span class="p-int-name"
									><span class="p-ell" title={i.path}>{i.title}</span><span class="p-proj" title="The project it lives in"><span class="p-pdot p-hue{p.hue ?? 1}" aria-hidden="true"></span>{p.name}</span></span
								>
								<span class="p-c3 sub">{capabilityOf(i, loginName)}</span>
								{#if compact}<span class="p-c3 sub">v{i.version || "—"} · <span class="tone-{tests.tone}">{tests.text}</span> · {madeByText(i, memberName)}</span>{/if}
								{#if i.buildState === "failed" && i.buildError}<span class="p-field-error">{i.buildError}</span>{/if}
							</div>
						</div>
					</td>
					{#if !compact}
						<td>
							<div class="p-cellstack">
								<span class="prompt" title={i.prompt}>“{i.prompt}”</span>
								<span class="p-c3 sub">{madeByText(i, memberName)}</span>
							</div>
						</td>
						<td><span class="p-mono">{i.version ? `v${i.version}` : "—"}</span></td>
						<td>
							<span class="p-tests-sum tone-{tests.tone}" title={i.tests.testedAt ? `Tested ${new Date(i.tests.testedAt).toLocaleString()}` : undefined}>
								{#if i.buildState === "building"}<span class="p-spinner sm"></span>{/if}
								{tests.text}{MARK[tests.tone] ? ` ${MARK[tests.tone]}` : ""}
							</span>
						</td>
					{/if}
					<td class="r">
						<button
							type="button"
							class="p-ib"
							aria-label="More for {i.title}"
							aria-haspopup="menu"
							aria-expanded={menuFor?.id === i.id}
							onclick={(e) => {
								e.stopPropagation();
								menuAnchor = e.currentTarget;
								menuFor = i;
							}}
							data-integration-more><Icon name="ellipsis" size="sm" /></button
						>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

{#if menuFor}
	{@const m = menuFor}
	{@const href = scriptHref(m)}
	<Menu anchor={menuAnchor} placement="bottom-end" label="More for {m.title}" onclose={() => (menuFor = null)}>
		<MenuItem icon="file-code" disabled={!href} onselect={() => href && void goto(href)}>Open script</MenuItem>
		<MenuItem icon="flask-conical" disabled={busy === m.id || m.buildState === "building" || m.version === 0} onselect={() => onTest(m.id)}>Run tests</MenuItem>
		<MenuItem icon="bot" disabled={busy === m.id || m.buildState === "building"} onselect={() => onAsk(m.id)}>Ask to change it…</MenuItem>
		<MenuDivider />
		<MenuItem icon="history" onselect={() => onVersions(m.id)}>Versions</MenuItem>
	</Menu>
{/if}

<style>
	.wrap {
		overflow: hidden;
	}
	tbody tr {
		cursor: pointer;
	}
	.name {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
	}
	.sub,
	.prompt {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.prompt {
		max-width: 360px;
	}
	.r {
		text-align: end;
	}
	.tone-ok {
		color: var(--success-text, var(--success));
	}
	.tone-bad {
		color: var(--danger-text);
	}
	.tone-warn {
		color: var(--warning-text, var(--text-2));
	}
	.tone-muted {
		color: var(--text-3);
	}
</style>
