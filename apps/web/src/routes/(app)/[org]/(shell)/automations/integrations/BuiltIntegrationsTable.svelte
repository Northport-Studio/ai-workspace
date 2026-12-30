<script lang="ts">
	/*
	 * The integrations agents built, one row each: its name and the project it lives in, the prompt it was made
	 * from, its version, how its tests went (`8 of 8`, `1 of 6`, `2 flaky`, `writing`) and Run tests / Ask to change.
	 * A failed build shows why under the name. Stateless: rows and callbacks come from the page.
	 */
	import type { BuiltIntegration } from "@yard/shared/contract";
	import { testsLabel } from "./built.ts";

	interface Props {
		integrations: BuiltIntegration[];
		projectName: (id: string) => string;
		busy: string | null;
		onTest: (id: string) => void;
		onAsk: (id: string) => void;
	}
	const { integrations, projectName, busy, onTest, onAsk }: Props = $props();
	const MARK = { ok: "✓", bad: "✗", warn: "⚠", muted: "" } as const;
</script>

<table class="p-table">
	<colgroup><col /><col /><col style="width:80px" /><col style="width:110px" /><col style="width:220px" /></colgroup>
	<thead>
		<tr><th>Integration</th><th>Made from prompt</th><th class="r">Version</th><th>Tests</th><th></th></tr>
	</thead>
	<tbody>
		{#each integrations as i (i.id)}
			{@const tests = testsLabel(i)}
			<tr>
				<td>
					<span class="p-tname">
						<span class="p-ell" title={i.path}>{i.title}</span>
						<span class="p-chip" title="The project it lives in"><span class="p-chip-title">{projectName(i.projectId)}</span></span>
					</span>
					{#if i.buildState === "failed" && i.buildError}<div class="p-field-error">{i.buildError}</div>{/if}
				</td>
				<td><span class="p-c3 prompt" title={i.prompt}>{i.prompt}</span></td>
				<td class="r">{i.version ? `v${i.version}` : "—"}</td>
				<td>
					<span class="p-tests-sum tone-{tests.tone}" title={i.tests.testedAt ? `Tested ${new Date(i.tests.testedAt).toLocaleString()}` : undefined}>
						{#if i.buildState === "building"}<span class="p-spinner sm"></span>{/if}
						{tests.text}{MARK[tests.tone] ? ` ${MARK[tests.tone]}` : ""}
					</span>
				</td>
				<td class="r">
					<button class="p-btn sm" disabled={busy === i.id || i.buildState === "building" || i.version === 0} onclick={() => onTest(i.id)}>Run tests</button>
					<button class="p-btn sm ghost" disabled={busy === i.id || i.buildState === "building"} onclick={() => onAsk(i.id)}>Ask to change</button>
				</td>
			</tr>
		{/each}
	</tbody>
</table>

<style>
	.prompt {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		max-width: 360px;
	}
	.tone-ok {
		color: var(--success);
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
