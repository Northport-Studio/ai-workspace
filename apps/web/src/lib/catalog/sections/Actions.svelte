<script lang="ts">
	/* Actions: every component of the section has a story; this lists them, each with what it shows. */
	import SectionIndex from "../SectionIndex.svelte";
	import { covers } from "./actions.covers.ts";
</script>

<SectionIndex section="actions" names={covers} />
