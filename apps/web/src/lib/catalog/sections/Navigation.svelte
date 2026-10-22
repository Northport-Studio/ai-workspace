<script lang="ts">
	/* Navigation and lists: every component of the section has a story; this lists them, each with what it shows. */
	import SectionIndex from "../SectionIndex.svelte";
	import { covers } from "./navigation.covers.ts";
</script>

<SectionIndex section="navigation" names={covers} />
