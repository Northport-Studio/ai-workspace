<script lang="ts">
	import { githubPillHtml, type GithubPillKind, type GithubPillState } from "../github-pill.ts";

	interface Props {
		kind: GithubPillKind;
		/** `containers.ts:997–1005`, `#12 Fix the fetch`, `abc1234`. */
		label: string;
		/** The address on GitHub. */
		href: string;
		state?: GithubPillState | null;
		/** Where a file opens in the app, when the workspace has it. */
		inApp?: string | null;
	}

	let { kind, label, href, state = null, inApp = null }: Props = $props();
</script>

<!-- One markup for the chip everywhere: chat replies are rendered to HTML with the same builder. -->
<!-- eslint-disable-next-line svelte/no-at-html-tags -- built from escaped props -->
{@html githubPillHtml({ kind, label, href, state, inApp })}
