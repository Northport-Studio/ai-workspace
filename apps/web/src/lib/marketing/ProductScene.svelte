<script lang="ts" module>
	import type { LinkedBlock, NotePreviewLine } from "@yard/shared/ui";

	/** Logical size of the scene; it is scaled to the frame's width. */
	const W = 1160;
	const H = 616;

	const NOTE: NotePreviewLine[] = [
		{ kind: "h", text: "Bulk select in the asset library" },
		{ kind: "p", text: "People delete assets one at a time today. Let them pick many and act once." },
		{ kind: "li", text: "Shift-click selects a range" },
		{ kind: "li", text: "Floating bar: Move to folder, Delete" },
		{ kind: "todo", text: "Undo for 8 seconds after Delete", done: true },
		{ kind: "todo", text: "Keyboard: A selects all" },
	];

	const LINKED: LinkedBlock[] = [
		{ id: "note", kind: "note", title: "Bulk select in the asset library" },
		{ id: "image", kind: "image", title: "selection-sketch.png" },
		{ id: "repo", kind: "repo", title: "northport/atlas" },
	];

	// A wireframe drawn as an image: picture content, so its colours are not design tokens.
	const SKETCH = `data:image/svg+xml,${encodeURIComponent(
		// tokens-allow: the pixels of a sample image, not interface colour
		`<svg xmlns='http://www.w3.org/2000/svg' width='230' height='130'><rect width='230' height='130' fill='#fbfaf8'/><rect x='14' y='14' width='84' height='10' rx='3' fill='#1b1a20'/><g fill='#ece9e4'><rect x='14' y='36' width='44' height='34' rx='5'/><rect x='66' y='36' width='44' height='34' rx='5'/><rect x='118' y='36' width='44' height='34' rx='5'/><rect x='170' y='36' width='44' height='34' rx='5'/></g><g fill='none' stroke='#c2410c' stroke-width='2'><rect x='14' y='36' width='44' height='34' rx='5'/><rect x='66' y='36' width='44' height='34' rx='5'/></g><rect x='52' y='88' width='126' height='26' rx='8' fill='#1b1a20'/><rect x='62' y='97' width='30' height='8' rx='3' fill='#fbfaf8'/><rect x='100' y='97' width='24' height='8' rx='3' fill='#9a97a3'/><rect x='132' y='97' width='36' height='8' rx='3' fill='#c2410c'/></svg>`,
	)}`;
</script>

<script lang="ts">
	import { BlockFrame, ContainerBox, FileAttachmentBlock, ImageBlock, LinkBlock, NoteBlock, PresenceCursor, RepoBlock } from "@yard/shared/ui";
</script>

<!--
	A still of the workspace canvas made from the real canvas components.
	Decorative: hidden from assistive tech, inert, and scaled as one picture.
-->
<div class="scene relative overflow-hidden rounded-panel bg-bg" style="aspect-ratio:16/8.5" aria-hidden="true" inert>
	<div class="scene-stage canvas-dots pointer-events-none absolute left-0 top-0 origin-top-left select-none" style="width:{W}px;height:{H}px">
		<BlockFrame id="scene-note" x={70} y={60} width={310} selected>
			<NoteBlock author="Henrik" preview={NOTE} />
		</BlockFrame>
		<BlockFrame id="scene-link" x={430} y={52} width={236} selected={false}>
			<LinkBlock
				title="Asset library: research notes"
				url="https://docs.example.com/asset-library-research"
				site="Docs"
				description="Interviews with five teams on how they clean up old assets."
			/>
		</BlockFrame>
		<BlockFrame id="scene-image" x={430} y={196} width={236} selected>
			<ImageBlock name="selection-sketch.png" src={SKETCH} height={130} />
		</BlockFrame>
		<BlockFrame id="scene-repo" x={96} y={372} width={290} selected={false}>
			<RepoBlock name="northport/atlas" branch="main" highlights={2} worktrees={1} onexplore={() => {}} />
		</BlockFrame>
		<BlockFrame id="scene-file" x={430} y={404} width={236} selected={false}>
			<FileAttachmentBlock name="q3-usage-report.pdf" size="2.4 MB" type="PDF" />
		</BlockFrame>
		<BlockFrame id="scene-container" x={716} y={112} width={384} height={300} z={1} selected={false}>
			<ContainerBox
				title="Bulk select in the asset library"
				status="ready"
				agentState="running"
				agentText="agent · Selection state + shift-range"
				additions={52}
				deletions={7}
				worktrees={2}
				linked={LINKED}
				specLine="spec.md · 1/3 criteria"
				selected={false}
			/>
		</BlockFrame>
		<PresenceCursor x={600} y={330} name="Andrew" colorClass="bg-avatar-2" />
		<PresenceCursor x={330} y={250} name="Sam" colorClass="bg-avatar-3" />
	</div>
</div>

<style>
	.scene {
		container-type: inline-size;
	}

	/* 100cqw / 1160px as a plain number: the frame's width over the scene's logical width. */
	.scene-stage {
		transform: scale(tan(atan2(100cqw, 1160px)));
	}
</style>
