<script lang="ts">
	/* Resources: every component of the section has a story; this lists them, each with what it shows. */
	import SectionIndex from "../SectionIndex.svelte";
	import { covers } from "./resources.covers.ts";
</script>

<SectionIndex section="resources" names={covers} />
