<script lang="ts">
	/**
	 * "Connect this computer to …?": a connection the web app in the window started and approved waits here for the
	 * person's yes. It is asked in this window's own screen, which no script of the web page can reach, so a page that
	 * was made to approve a code (another organization's, say) cannot connect this computer on its own.
	 */
	import { Button, Logo } from "@yard/shared/ui";

	interface Props {
		/** Who the computer would run for: "you" for a personal runner, else organization names. Empty: the terminal only. */
		orgs: string[];
		busy: boolean;
		onanswer: (yes: boolean) => void;
	}
	let { orgs, busy, onanswer }: Props = $props();

	const names = $derived(orgs.map((o) => (o === "you" ? "just you" : o)));
	const who = $derived(names.length ? names.join(", ") : null);
</script>

<section class="mx-auto flex w-full max-w-lg flex-col items-center gap-4 py-16 text-center" data-confirm-connect>
	<Logo size={32} markOnly />
	<h1 class="m-0 text-h2 font-bold">Connect this computer{who ? ` to run workspaces for ${who}` : ""}?</h1>
	<p class="m-0 text-fg-muted">
		You approved this in Yard. The <code>yard</code> command here will act as you{who ? ", and Yard can start workspaces and agents on this computer" : ""}. Nothing is set up until you say yes.
	</p>
	<div class="flex w-full gap-2">
		<Button variant="secondary" size="lg" full onclick={() => onanswer(false)} disabled={busy} data-confirm-no>Don't connect</Button>
		<Button variant="primary" size="lg" full onclick={() => onanswer(true)} disabled={busy} data-confirm-yes>Connect</Button>
	</div>
</section>
