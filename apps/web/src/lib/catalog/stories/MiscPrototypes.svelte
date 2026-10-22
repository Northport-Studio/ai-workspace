<script lang="ts">
	import { PrototypeBlock, PrototypeForm, PrototypeHeader, PrototypePreview, PrototypeRoundRail, type PreviewFit, type RailRound, PrototypeProgress, PrototypeProjectStrip, PrototypeReview, PrototypeScreenCard, PrototypeScreenView, ScreenComments, type PrototypeCard, type PrototypeTile, type ReviewComment, type ReviewHistory, type ReviewScreen, type ScreenCommentItem, type ScreenPin } from "@yard/shared/ui";

	let {
		kind = "PrototypeBlock",
		blockState = "gallery",
		canEdit = true,
		reviewState = "review",
		round = 2,
		what = "",
		from = "",
		phone = false,
		withBlocks = false,
		stage = "In review",
		making = false,
		badge = "Reworked",
		kept = true,
		cardComments = 2,
		reworking = false,
		commentsOpen = false,
		commentsMode = "thread",
		pins = true,
		pinOpen = true,
		screenKept = true,
		progress = "asking",
		strip = "one project",
		railSize = "md",
		fit = "width",
		tall = true,
	}: {
		kind?: string;
		railSize?: "md" | "sm";
		fit?: PreviewFit;
		tall?: boolean;
		blockState?: string;
		canEdit?: boolean;
		reviewState?: string;
		round?: number;
		what?: string;
		from?: string;
		phone?: boolean;
		withBlocks?: boolean;
		stage?: string;
		making?: boolean;
		badge?: string;
		kept?: boolean;
		cardComments?: number;
		reworking?: boolean;
		commentsOpen?: boolean;
		commentsMode?: string;
		pins?: boolean;
		pinOpen?: boolean;
		screenKept?: boolean;
		progress?: string;
		strip?: string;
	} = $props();

	/** The projects a strip is shown with, per state. */
	const STRIP: Record<string, { slug: string; title: string; state: "active" | "done"; statusLabel: string; tone?: "ok" | "info"; step?: string }[]> = {
		"one project": [{ slug: "fix-invite-emails", title: "Fix invite emails", state: "active", statusLabel: "Working", tone: "info", step: "step 3 of 5" }],
		"two projects": [
			{ slug: "fix-invite-emails", title: "Fix invite emails", state: "active", statusLabel: "Working", tone: "info", step: "step 3 of 5" },
			{ slug: "hosting-domains", title: "Hosting domains", state: "active", statusLabel: "Spec ready", tone: "info" },
			{ slug: "runner-onboarding", title: "Runner onboarding v1", state: "done", statusLabel: "Merged", tone: "ok" },
		],
		"only done": [{ slug: "runner-onboarding", title: "Runner onboarding v1", state: "done", statusLabel: "Merged", tone: "ok" }],
		none: [],
	};

	let note = $state("");
	const say = (text: string) => () => (note = text);
	const noop = () => {};

/** A stand-in for the picture of a mocked page: a top bar, a side list and a grid of tiles, with what the screen adds. */
	function shot(kind: "plain" | "selected" | "bar" | "dialog" | "folder" | "phone"): string {
		const tiles = [0, 1, 2, 3]
			.flatMap((col) => [0, 1, 2].map((row) => ({ col, row })))
			.map(({ col, row }) => {
				const picked = kind !== "plain" && kind !== "phone" && (col + row * 2) % 5 === 1;
				return `<rect x="${92 + col * 62}" y="${40 + row * 50}" width="52" height="40" rx="2" fill="gray" fill-opacity="${picked ? 0.42 : 0.16}" stroke="${picked ? "black" : "none"}" stroke-opacity="0.75"/>`;
			})
			.join("");
		const extra =
			kind === "bar"
				? `<rect x="150" y="174" width="130" height="14" rx="3" fill="black" fill-opacity="0.8"/>`
				: kind === "dialog"
					? `<rect width="360" height="225" fill="black" fill-opacity="0.28"/><rect x="110" y="62" width="150" height="84" rx="4" fill="white"/><rect x="122" y="76" width="84" height="8" rx="2" fill="black" fill-opacity="0.8"/><rect x="122" y="94" width="120" height="5" rx="2" fill="gray" fill-opacity="0.5"/><rect x="204" y="122" width="44" height="14" rx="3" fill="crimson"/><rect x="154" y="122" width="44" height="14" rx="3" fill="none" stroke="gray"/>`
					: kind === "folder"
						? `<rect x="150" y="150" width="130" height="14" rx="3" fill="black" fill-opacity="0.8"/><rect x="190" y="92" width="88" height="52" rx="3" fill="white" stroke="gray"/><rect x="198" y="102" width="60" height="5" rx="2" fill="gray" fill-opacity="0.6"/><rect x="198" y="114" width="52" height="5" rx="2" fill="gray" fill-opacity="0.6"/>`
						: "";
		const body =
			kind === "phone"
				? `<rect width="360" height="225" fill="gray" fill-opacity="0.06"/><rect x="146" y="14" width="68" height="196" rx="8" fill="white" stroke="gray" stroke-opacity="0.6"/><rect x="154" y="30" width="24" height="26" rx="2" fill="gray" fill-opacity="0.4" stroke="black"/><rect x="182" y="30" width="24" height="26" rx="2" fill="gray" fill-opacity="0.16"/><rect x="154" y="60" width="24" height="26" rx="2" fill="gray" fill-opacity="0.16"/><rect x="182" y="60" width="24" height="26" rx="2" fill="gray" fill-opacity="0.4" stroke="black"/><rect x="154" y="186" width="52" height="12" rx="3" fill="black" fill-opacity="0.8"/>`
				: `<rect width="360" height="225" fill="gray" fill-opacity="0.06"/><rect width="360" height="24" fill="gray" fill-opacity="0.14"/><rect x="10" y="9" width="46" height="6" rx="2" fill="gray" fill-opacity="0.6"/>${[0, 1, 2, 3].map((i) => `<rect x="12" y="${44 + i * 16}" width="${i === 1 ? 56 : 44}" height="6" rx="2" fill="gray" fill-opacity="${i === 1 ? 0.7 : 0.35}"/>`).join("")}${tiles}${extra}`;
		return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="900" viewBox="0 0 360 225">${body}</svg>`)}`;
	}

		const TILES: PrototypeTile[] = [
		{ id: "selecting", name: "Selecting", src: shot("selected"), comments: 0 },
		{ id: "bulk-bar", name: "Bulk bar", src: shot("bar"), comments: 0 },
		{ id: "delete", name: "Delete", src: shot("dialog"), comments: 1, newest: 'Say how many assets, not "these items".' },
		{ id: "move", name: "Move to folder", src: shot("folder"), comments: 1, newest: "The folder list needs a search field." },
		{ id: "undo", name: "Undo", src: shot("bar"), comments: 0 },
		{ id: "phone", name: "On a phone", src: shot("phone"), comments: 1, newest: "Bar covers the last row?" },
	];
	const FIRST: PrototypeTile[] = [{ id: "today", name: "The page today", src: shot("plain"), comments: 0, capture: true }, ...TILES.slice(0, 2)];
	let picked = $state(new Set<string>(["delete"]));
	const CHANGES = { selecting: "unchanged", "bulk-bar": "changed", delete: "changed", move: "new", undo: "new", phone: "new" } as const;
	const MARKED: PrototypeTile[] = [{ id: "today", name: "The page today", src: shot("plain"), comments: 0, capture: true }, ...TILES.map((tile) => ({ ...tile, change: CHANGES[tile.id as keyof typeof CHANGES] }))];
	const RAIL: RailRound[] = [
		{ round: 1, detail: "3 screens, from the request" },
		{ round: 2, detail: "6 screens, from 2 comments" },
	];
	const CHANGED = ["The bar says how many assets are selected", "Delete asks before it deletes"];
	/** A tall phone page: a column of cards, for the preview's strip. */
	const TALL = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="390" height="1880" viewBox="0 0 390 1880"><rect width="390" height="1880" fill="white"/>${Array.from({ length: 12 }, (_, i) => `<rect x="16" y="${24 + i * 154}" width="358" height="136" rx="8" fill="gray" fill-opacity="${i % 3 === 1 ? 0.35 : 0.14}"/>`).join("")}</svg>`)}`;

	const SCREENS: ReviewScreen[] = TILES.map((tile) => ({ id: tile.id, name: tile.name, src: tile.src, page: `prototypes/bulk-select/round-2/${tile.id}.html`, pageHref: "#", comments: tile.comments, newest: tile.newest }));
	const OPEN: ReviewComment[] = [{ id: "c1", author: "Alex", when: "today 10:12", text: 'Say how many assets, not "these items". Keep Cancel on the left.', mine: true }];
	const HISTORY: ReviewHistory[] = [{ round: 2, comments: [{ id: "c0", author: "Alex", when: "yesterday 16:40", text: "The button should say Delete, not Remove." }] }];
	let screenId = $state("delete");
	let reviewRound = $state(2);
	let draft = $state("");
	let comments = $state(OPEN);
	let editing = $state<{ id: string; text: string } | null>(null);
	let reviewView = $state<"round" | "previous" | "today" | "side">("round");
	let reviewAgainst = $state<"today" | "previous">("today");
	let pending = $state<{ x: number; y: number } | null>(null);
	let roundDraft = $state("");
	$effect(() => {
		reviewRound = Number(round);
	});
	const reviewed = $derived(reviewRound === 2 ? SCREENS : SCREENS.slice(0, 5).map((screen) => ({ ...screen, page: screen.page.replace("round-2", "round-1"), comments: 0, newest: undefined })));

	const PAGE_COMMENTS: ScreenCommentItem[] = [
		{ id: "k1", n: 1, author: "Henrik", age: "10 min ago", text: "Docs read better pinned at the top of the side nav.", replies: [{ id: "k1r", author: "Agent", age: "9 min ago", text: "moving Docs to a pinned row when you refine.", agent: true }] },
		{ id: "k2", n: 2, author: "Alex", age: "6 min ago", text: "The doc header still has too much in it.", sent: true, attachments: [{ id: "a1", label: "header-sketch.png", icon: "paperclip", href: "#" }, { id: "a2", label: "Launch plan", icon: "file-text", href: "#" }], replies: [] },
	];
	const PINS: ScreenPin[] = [
		{ id: "k1", n: 1, x: 0.16, y: 0.3 },
		{ id: "k2", n: 2, x: 0.5, y: 0.08 },
	];
	let pageDraft = $state("");
	let replyTo = $state<{ id: string; author: string } | null>(null);
	let screenDraft = $state("");
	let openComments = $state(false);
	$effect(() => {
		openComments = commentsOpen;
	});
	let pin = $state<string | null>(null);
	$effect(() => {
		pin = pinOpen ? "k1" : null;
	});
	let keptNow = $state(true);
	$effect(() => {
		keptNow = kept;
	});
	let pageRound = $state(24);

	const card = $derived<PrototypeCard>({
		id: "page",
		name: "A · Page",
		src: shot("selected"),
		...(badge ? { badge: badge as "Reworked" } : {}),
		comments: cardComments,
		kept: keptNow,
		...(reworking ? { reworking: 1 } : {}),
	});
	const stages: Record<string, { label: string; tone: "info" | "warn" | "ok"; detail: string; target?: string }> = {
		"In review": { label: "In review", tone: "warn", detail: "4 comments to send with Refine" },
		"A round in the making": { label: "Making round 25", tone: "info", detail: "The agent is at work on the next round" },
		"Spec written": { label: "Spec written", tone: "ok", detail: "Board rethink spec" },
		"In a project": { label: "In a project", tone: "info", detail: "Board rethink · Working", target: "project:p" },
		Done: { label: "Done", tone: "ok", detail: "Shipped in Board rethink" },
	};
	const currentStage = $derived(stages[stage] ?? stages["In review"]!);
	const pageComments = $derived(commentsMode === "empty" ? [] : commentsMode === "read-only" ? PAGE_COMMENTS.slice(1) : PAGE_COMMENTS);
</script>

{#if kind === "PrototypeBlock"}
	<div class="w-[520px] max-w-full">
		{#if blockState === "gallery"}
			<PrototypeBlock title="Bulk select in the asset library" round={2} screens={MARKED} rounds={RAIL} changed={CHANGED} roundComments={1} folder="prototypes/bulk-select/round-2" comments={4} refine={4} selected={picked} onround={say("open round")} onchanges={say("what changed")} oncommentround={say("comment on the whole round")} {canEdit} onopen={(id) => (note = id ? `review ${id}` : "open the review")} onselect={(id) => { const next = new Set(picked); if (!next.delete(id)) next.add(id); picked = next; }} onrefine={say("refine")} onspec={say("create spec")} onstart={say("start work")} onlog={say("open its log")} onfolder={say("open the folder")} />
		{:else if blockState === "no comments"}
			<PrototypeBlock title="Bulk select in the asset library" round={1} screens={FIRST} folder="prototypes/bulk-select/round-1" {canEdit} onopen={noop} onselect={noop} onrefine={noop} onspec={say("create spec")} onstart={say("start work")} onlog={noop} onfolder={noop} />
		{:else if blockState === "working"}
			<PrototypeBlock title="Share a folder with a client" round={0} screens={[]} working={{ caption: "Reading src/routes/folders/+page.svelte" }} request="A share dialog for folders: pick people, read-only or edit, and a link that expires." {canEdit} onlog={say("open its log")} onstop={say("stop")} />
		{:else if blockState === "refining"}
			<PrototypeBlock title="Bulk select in the asset library" round={2} screens={TILES} folder="prototypes/bulk-select/round-2" comments={3} working={{ caption: null }} {canEdit} onopen={noop} onlog={noop} onstop={noop} onrefine={noop} onspec={noop} onstart={noop} />
		{:else if blockState === "asking"}
			<PrototypeBlock title="Share a folder with a client" round={0} screens={[]} asking={{ questions: ["Which page should the share dialog open from: the folder list or the folder itself?"] }} request="A share dialog for folders: pick people, read-only or edit, and a link that expires." {canEdit} onlog={say("open its log")} onanswer={say("answer")} onretry={noop} />
		{:else if blockState === "asking, next round"}
			<PrototypeBlock title="Bulk select in the asset library" round={1} screens={FIRST} folder="prototypes/bulk-select/round-1" comments={1} asking={{ questions: ["Should Delete ask for confirmation, or offer Undo afterwards?", "Is the bar also shown on a phone?"] }} {canEdit} onopen={noop} onlog={noop} onanswer={say("answer")} onrefine={noop} onspec={noop} onstart={noop} onfolder={noop} />
		{:else if blockState === "empty"}
			<PrototypeBlock title="Share a folder with a client" round={0} screens={[]} request="A share dialog for folders." {canEdit} onlog={noop} onretry={say("ask again")} />
		{:else if blockState === "error"}
			<PrototypeBlock title="Share a folder with a client" round={0} screens={[]} request="A share dialog for folders." error="The agent stopped with an error. Open its log to see why." {canEdit} onlog={noop} onretry={say("ask again")} />
		{:else if blockState === "loading"}
			<PrototypeBlock title="Bulk select in the asset library" round={2} screens={[]} loading />
		{:else}
			<PrototypeBlock title="Bulk select in the asset library" round={2} screens={TILES.slice(0, 3)} folder="prototypes/bulk-select/round-2" comments={1} refine={1} onopen={noop} />
		{/if}
	</div>
{:else if kind === "PrototypeRoundRail"}
	<PrototypeRoundRail rounds={RAIL} round={2} next={{ round: 3, detail: "4 comments waiting" }} size={railSize} onround={say("open round")} />
{:else if kind === "PrototypePreview"}
	<div class="flex h-[480px] w-full min-w-0 flex-col bg-bg-subtle p-4">
		<PrototypePreview src={tall ? TALL : shot("dialog")} alt="A screen" {fit} pins={[{ id: "p1", n: 1, x: 0.5, y: tall ? 0.3 : 0.4 }]} pending={{ x: 0.7, y: tall ? 0.08 : 0.7 }} areas={tall ? [] : [{ n: 1, x: 0.3, y: 0.27, w: 0.42, h: 0.38 }]} onpick={noop} />
	</div>
{:else if kind === "PrototypeReview"}
	{#if reviewState === "narrow"}
		<div class="h-[720px] w-[390px] max-w-full overflow-hidden rounded-panel border border-line">
			<PrototypeReview variant="narrow" title="Bulk select in the asset library" rounds={[1, 2]} round={2} current={2} screens={SCREENS.slice(2)} screenId="delete" comments={OPEN} history={HISTORY} total={3} refine={3} {canEdit} draft="" onround={noop} onscreen={noop} ondraft={noop} oncomment={noop} onrefine={noop} onspec={noop} onstart={noop} onclose={noop} />
		</div>
	{:else if reviewState === "working"}
		<div class="h-[520px] w-full overflow-hidden rounded-panel border border-line">
			<PrototypeReview title="Bulk select in the asset library" rounds={[2]} round={2} current={2} screens={SCREENS.slice(0, 3)} screenId="delete" comments={[{ ...OPEN[0]!, sent: true }]} history={[]} total={1} working={{ caption: "Editing round-3/delete.html" }} {canEdit} draft="" onround={noop} onscreen={noop} ondraft={noop} oncomment={noop} onlog={noop} onclose={noop} />
		</div>
	{:else if reviewState === "asking"}
		<div class="h-[520px] w-full overflow-hidden rounded-panel border border-line">
			<PrototypeReview title="Bulk select in the asset library" rounds={[2]} round={2} current={2} screens={SCREENS.slice(0, 3)} screenId="delete" comments={[{ ...OPEN[0]!, sent: true }]} history={[]} total={1} asking={{ questions: ["Should Delete ask for confirmation, or offer Undo afterwards?"] }} {canEdit} draft="" onround={noop} onscreen={noop} ondraft={noop} oncomment={noop} onlog={noop} onanswer={say("answer")} onclose={noop} />
		</div>
	{:else}
		<div class="h-[640px] w-full overflow-hidden rounded-panel border border-line">
			<PrototypeReview
				title="Bulk select in the asset library"
				rounds={[1, 2]}
				round={reviewRound}
				current={2}
				screens={reviewRound === 2 ? [{ id: "today", name: "The page today", src: shot("plain"), page: "", comments: 0, capture: true }, ...reviewed.map((screen) => ({ ...screen, change: CHANGES[screen.id as keyof typeof CHANGES], previousSrc: screen.id === "selecting" || screen.id === "bulk-bar" || screen.id === "delete" ? shot("plain") : undefined }))] : reviewed}
				{screenId}
				rail={RAIL}
				next={reviewRound === 2 ? { round: 3, detail: "4 waiting" } : null}
				todaySrc={shot("plain")}
				view={reviewView}
				onview={(value) => (reviewView = value)}
				against={reviewAgainst}
				onagainst={(value) => (reviewAgainst = value)}
				notes={{ changed: screenId === "delete" ? [{ n: 2, what: CHANGED[1]!, why: "Deleting many assets at once cannot be undone" }] : [], untouched: ["Folder tree on the left: drawn as a placeholder only"] }}
				areas={screenId === "delete" ? [{ n: 2, x: 0.3, y: 0.27, w: 0.42, h: 0.38 }] : []}
				pending={pending}
				onpick={(x, y) => (pending = { x, y })}
				onunpin={() => (pending = null)}
				whole={screenId === "_round"}
				onwhole={() => (screenId = "_round")}
				roundComments={[{ id: "r1", author: "Henrik", when: "today 10:31", text: "Say asset, not item, on every screen." }]}
				{roundDraft}
				onrounddraft={(text) => (roundDraft = text)}
				oncommentround={() => (roundDraft = "")}
				comments={reviewRound === 2 && screenId === "delete" ? comments.map((c, i) => ({ ...c, n: i + 1, ...(i === 0 ? { x: 0.62, y: 0.55 } : {}) })) : []}
				history={screenId === "delete" && reviewRound === 2 ? HISTORY : []}
				total={3}
				refine={3}
				{canEdit}
				{draft}
				{editing}
				onround={(next) => (reviewRound = next)}
				onscreen={(id) => (screenId = id)}
				ondraft={(text) => (draft = text)}
				oncomment={() => {
					comments = [...comments, { id: `c${comments.length + 2}`, author: "Alex", when: "just now", text: draft, mine: true }];
					draft = "";
				}}
				onedit={(id) => (editing = { id, text: comments.find((c) => c.id === id)?.text ?? "" })}
				oneditdraft={(text) => editing && (editing = { ...editing, text })}
				onsave={() => {
					comments = comments.map((c) => (c.id === editing?.id ? { ...c, text: editing.text } : c));
					editing = null;
				}}
				oncanceledit={() => (editing = null)}
				ondelete={(id) => (comments = comments.filter((c) => c.id !== id))}
				onfiles={say("open the folder")}
				onrefine={say("refine")}
				onspec={say("create spec")}
				onstart={say("start work")}
				onlog={say("open its log")}
				onclose={say("close")}
			/>
		</div>
	{/if}
{:else if kind === "PrototypeForm"}
	<div class="w-[400px] max-w-full">
		<PrototypeForm {what} {from} {phone} blocks={withBlocks ? ["Bulk select in the asset library", "Support thread #4471"] : undefined} onwhat={noop} onfrom={noop} onphone={noop} onsubmit={say("make the prototype")} />
	</div>
{:else if kind === "PrototypeHeader"}
	<div class={phone ? "w-[390px] max-w-full rounded-panel border border-line" : "w-[720px] max-w-full"}>
		<PrototypeHeader
			{phone}
			title="Board rethink"
			subtitle={phone ? "Prototype · 4 of 6 screens kept" : making ? "Prototype · round 25 in the making · made from Launch and 3 images" : "Prototype · 4 of 6 screens kept · made from Launch and 3 images"}
			short={phone ? "4 of 6 kept · 4 comments" : undefined}
			round={making ? 25 : pageRound}
			rounds={making ? [23, 24, 25] : [22, 23, 24]}
			making={making ? 25 : undefined}
			stage={making ? stages["A round in the making"]! : currentStage}
			usedIn={stage === "In a project" && !phone ? [{ id: "doc:launch", kind: "doc", label: "Launch" }, { id: "spec:s", kind: "spec", label: "Spec" }, { id: "project:p", kind: "project", label: "Project" }] : []}
			onround={(n) => (pageRound = n)}
			onused={(id) => (note = `open ${id}`)}
			oninsert={say("insert into a doc")}
			onstart={say("start work")}
			onspec={say("write spec")}
		/>
	</div>
{:else if kind === "PrototypeProjectStrip"}
	<div class="w-[760px] max-w-full">
		<PrototypeProjectStrip projects={STRIP[strip] ?? []} {canEdit} onopen={(slug) => (note = `open project ${slug}`)} onlink={say("link to a project")} onstart={say("start work")} />
	</div>
{:else if kind === "PrototypeProgress"}
	<div class="w-[720px] max-w-full">
		<PrototypeProgress
			progress={progress === "working"
				? { kind: "working", round, caption: "Rebuilding the asset grid with the product's own styles" }
				: progress === "stopped"
					? { kind: "stopped", round, error: "The agent stopped with an error. Open its log to see why." }
					: progress === "waiting"
						? { kind: "waiting", round: 1 }
						: { kind: "asking", round, questions: ["What is the page in this prototype for, and who uses it?", "Which platform is the prototype for?", "References for the prototype"] }}
			{canEdit}
			onanswer={say("answer in its chat")}
			onlog={say("open its log")}
		/>
	</div>
{:else if kind === "PrototypeScreenCard"}
	<div class="w-[260px] pb-[300px]">
		<PrototypeScreenCard
			{card}
			commentsOpen={openComments}
			onopen={say("open A · Page")}
			oncomments={() => (openComments = !openComments)}
			onkept={(next) => (keptNow = next)}
			popover={openComments ? cardPopover : undefined}
		/>
	</div>
	{#snippet cardPopover()}
		<ScreenComments title="A · Page" comments={PAGE_COMMENTS} placeholder="Reply, or comment on A · Page" draft={pageDraft} {replyTo} style="left:calc(100% - 24px);top:calc(100% - 8px)" ondraft={(text) => (pageDraft = text)} onsubmit={() => ((note = `comment: ${pageDraft}`), (pageDraft = ""))} onreply={(id) => (replyTo = id ? { id, author: PAGE_COMMENTS.find((c) => c.id === id)?.author ?? "" } : null)} onclose={() => (openComments = false)} />
	{/snippet}
{:else if kind === "ScreenComments"}
	<div class="relative h-[440px] w-[360px] max-w-full">
		<ScreenComments
			title={commentsMode === "empty" ? "Comment 3" : "A · Page"}
			comments={pageComments}
			placeholder={commentsMode === "read-only" ? "" : "Reply, or comment on A · Page"}
			draft=""
			canEdit={commentsMode !== "read-only"}
			empty={commentsMode === "empty" ? "What should change here?" : undefined}
			style="left:0;top:0"
			attached={commentsMode === "thread" ? [{ id: "d1", label: "flow.pdf", icon: "paperclip", progress: 0.4 }, { id: "d2", label: "Pricing note", icon: "square-dashed" }] : []}
			attachFind={{ place: "In this workspace", items: [{ id: "doc:1", label: "Launch plan", icon: "file-text", badge: "Doc", inPlace: false }], onpick: noop }}
			onfiles={noop}
			onunattach={noop}
			ondraft={noop}
			onsubmit={noop}
			onreply={noop}
			onclose={noop}
		/>
	</div>
{:else}
	<div class="w-[760px] max-w-full">
		<PrototypeScreenView
			name="A · Page"
			src={shot("selected")}
			thumbs={[{ id: "page", name: "A · Page", src: shot("selected"), kept: screenKept }, { id: "compose", name: "B · Compose", src: shot("bar"), kept: true }, { id: "stacks", name: "E · Stacks", src: shot("dialog"), kept: false }]}
			currentId="page"
			pins={pins ? PINS : []}
			openPin={pins && pinOpen ? (PINS.find((p) => p.id === pin) ?? null) : null}
			comments={pins ? 2 : 0}
			kept={screenKept}
			pageHref="#"
			onall={say("all screens")}
			onscreen={(id) => (note = `screen ${id}`)}
			onpick={(x, y) => (note = `pin at ${Math.round(x * 100)}%, ${Math.round(y * 100)}%`)}
			onpin={(id) => (pin = pin === id ? null : id)}
			oncomments={noop}
			onkept={noop}
			popover={pinComment}
			draft={screenDraft}
			ondraft={(text) => (screenDraft = text)}
			oncomment={() => ((note = `comment on the screen: ${screenDraft}`), (screenDraft = ""))}
		/>
		{#snippet pinComment(style: string)}
			<ScreenComments title={`Comment ${PINS.find((p) => p.id === pin)?.n ?? 1}`} comments={PAGE_COMMENTS.filter((c) => c.id === pin)} placeholder="Reply, or comment on Comment 1" draft="" {style} ondraft={noop} onsubmit={noop} onclose={() => (pin = null)} />
		{/snippet}
	</div>
{/if}
{#if note}<p class="m-0 mt-2 font-mono text-small text-fg-muted" data-catalog-event>last: {note}</p>{/if}
