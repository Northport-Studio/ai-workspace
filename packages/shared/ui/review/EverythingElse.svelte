<script lang="ts">
	import type { Snippet } from "svelte";
	import type { ReviewChange, ReviewGroup } from "../../src/contract/review.ts";
	import Icon from "../Icon.svelte";
	import PageCard from "../container/PageCard.svelte";
	import ReviewKind from "./ReviewKind.svelte";
	import { changeName, GROUP_LABEL, GROUP_NOTE, lines } from "./review-ui.ts";

	interface Props {
		changes: ReviewChange[];
		/** Groups opened. */
		open: ReviewGroup[];
		ontoggle: (group: ReviewGroup) => void;
		/** A folded change opened to its reader view and proof. */
		openChange: string | null;
		onchange: (id: string) => void;
		/** What an opened change shows: its meaning, proof and "Show the lines". */
		detail: Snippet<[ReviewChange]>;
	}

	let { changes, open, ontoggle, openChange, onchange, detail }: Props = $props();

	const ORDER: ReviewGroup[] = ["readFirst", "moved", "sameEdit", "newCode", "tests", "setup", "folded"];
	/** Bar colours: each is named in the legend beside its number. */
	const BAR: Record<ReviewGroup, string> = { readFirst: "bg-danger", moved: "bg-info", sameEdit: "bg-info", newCode: "bg-warn", tests: "bg-accent", setup: "bg-fg-muted", folded: "bg-line-strong" };
	const sum = (g: ReviewGroup) => changes.filter((c) => c.group === g).reduce((n, c) => n + c.additions + c.deletions, 0);
	const sizes = $derived(ORDER.map((g) => ({ g, n: sum(g) })).filter((s) => s.n > 0));
	const total = $derived(sizes.reduce((n, s) => n + s.n, 0));
	const rest = $derived(ORDER.filter((g) => g !== "readFirst" && changes.some((c) => c.group === g)));
	const badge = (g: ReviewGroup): { label: string; tone: "ok" | "danger" | "neutral" } => {
		const members = changes.filter((c) => c.group === g);
		if (g === "folded") {
			const holds = members.filter((c) => c.proof?.holds).length;
			return { label: `✓ ${holds} ${holds === 1 ? "proof holds" : "proofs hold"}`, tone: holds === members.length ? "ok" : "danger" };
		}
		return { label: { moved: "Read what moved", sameEdit: "Read one", newCode: "Read by module", tests: "Skim", setup: "Covered above", readFirst: "" }[g], tone: "neutral" };
	};
	const files = (g: ReviewGroup) => new Set(changes.filter((c) => c.group === g).flatMap((c) => c.paths.slice(0, 1))).size;
</script>

<PageCard title="Everything else" flush data={{ "data-review-card": "everything-else" }}>
	{#snippet aside()}<span>{lines(total - sum("readFirst"))} in {new Set(changes.filter((c) => c.group !== "readFirst").map((c) => c.paths[0])).size} files</span>{/snippet}
	<div class="flex flex-col gap-2 px-4 py-3">
		<div class="flex h-2.5 w-full overflow-hidden rounded-full bg-bg-subtle" role="img" aria-label={sizes.map((s) => `${GROUP_LABEL[s.g]} ${s.n}`).join(", ")}>
			{#each sizes as s (s.g)}<span class={BAR[s.g]} style="width:{(s.n / Math.max(1, total)) * 100}%"></span>{/each}
		</div>
		<p class="m-0 flex flex-wrap gap-x-4 gap-y-1 text-small text-fg-muted" data-review-legend>
			{#each sizes as s (s.g)}<span class="flex items-center gap-1.5"><span class={`h-2.5 w-2.5 flex-none rounded-sm ${BAR[s.g]}`}></span>{GROUP_LABEL[s.g]}, {s.n.toLocaleString("en-US")}</span>{/each}
		</p>
	</div>
	<ul class="m-0 flex list-none flex-col p-0">
		{#each rest as g (g)}
			{@const members = changes.filter((c) => c.group === g)}
			{@const b = badge(g)}
			<li class="border-t border-line" data-review-group={g}>
				<button type="button" class="flex min-h-11 w-full items-start gap-2 border-none bg-transparent px-3 py-2.5 text-left text-fg hover:bg-surface-hover" aria-expanded={open.includes(g)} onclick={() => ontoggle(g)}>
					<Icon name={open.includes(g) ? "chevron-down" : "chevron-right"} size={16} class="mt-1 flex-none text-fg-muted" />
					<span class="flex min-w-0 flex-1 flex-col">
						<span class="text-body font-semibold">{GROUP_LABEL[g]}, <span class="font-normal">{GROUP_NOTE[g]}</span></span>
						<span class="text-small text-fg-muted">{lines(sum(g))} in {files(g)} {files(g) === 1 ? "file" : "files"}, {members.length} {members.length === 1 ? "change" : "changes"}</span>
					</span>
					<ReviewKind label={b.label} tone={b.tone} />
				</button>
				{#if open.includes(g)}
					<ul class="m-0 flex list-none flex-col p-0 pb-1">
						{#each members as c (c.id)}
							<li class="border-t border-line first:border-t-0" data-review-change={c.id}>
								<button type="button" class="flex min-h-11 w-full items-center gap-2 border-none bg-transparent py-1.5 pl-9 pr-3 text-left text-fg hover:bg-surface-hover" aria-expanded={openChange === c.id} onclick={() => onchange(c.id)}>
									{#if g === "folded"}<Icon name="layers" size={14} class="flex-none text-fg-muted" label="Folded" />{/if}
									<span class="min-w-0 flex-1 truncate"><span class="font-mono text-small font-semibold">{changeName(c)}</span> <span class="font-mono text-small text-fg-muted">{c.paths[0]}</span></span>
									<ReviewKind label={c.kind} />
									<span class="flex-none font-mono text-small max-sm:hidden"><span class="text-ok-text">+{c.additions}</span> <span class="text-danger-text">−{c.deletions}</span></span>
								</button>
								{#if openChange === c.id}<div class="border-t border-line bg-bg px-4 py-3">{@render detail(c)}</div>{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</li>
		{/each}
	</ul>
</PageCard>
