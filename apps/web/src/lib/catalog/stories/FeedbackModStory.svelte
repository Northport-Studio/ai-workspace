<script lang="ts">
	import FeedbackInboxView from "../../../../../../mods/feedback/lib/FeedbackInboxView.svelte";
	import { FeedbackInbox } from "../../../../../../mods/feedback/lib/inbox.svelte.ts";
	import { DRAFT_FORM, ENTRIES, FORM } from "./FeedbackModData.ts";

	/* The Feedback mod's page (O37) drawn from fixtures: the inbox is made and filled here, nothing is fetched. */
	let { state = "loaded", edit = true }: { state?: string; edit?: boolean } = $props();

	const noop = () => {};

	function model(): FeedbackInbox {
		const inbox = new FeedbackInbox({ workspaceId: "ws_story_feedback", workspaceName: "Atlas", canEdit: () => edit, toast: noop });
		inbox.settingsLoaded = true;
		if (state === "loading") return inbox;
		if (state === "empty") {
			inbox.form = DRAFT_FORM;
			inbox.entries = [];
			return inbox;
		}
		inbox.form = FORM;
		inbox.state = "all";
		inbox.source = "all";
		inbox.entries = ENTRIES;
		inbox.counts = { inbox: ENTRIES.length, archived: 3 };
		if (state === "selected") inbox.selection.ids = ["fe_1", "fe_4"];
		return inbox;
	}

	const inbox = $derived(model());
</script>

<div class="fb-story">
	<FeedbackInboxView
		{inbox}
		base="#w"
		org="acme"
		containerHref={(slug) => `#c/${slug}`}
		projectState={(m) => (m.kind === "project" && !m.removed ? { label: "Working", tone: "info" } : null)}
		ticketsOn
		landed={null}
		onmake={noop}
		onmaketickets={async () => false}
	/>
</div>

<style>
	.fb-story {
		display: flex;
		flex-direction: column;
		align-self: stretch;
		width: 100%;
		height: 100%;
		min-height: 0;
	}
</style>
