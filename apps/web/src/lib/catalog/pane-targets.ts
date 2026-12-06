/**
 * Each resource in a narrow split pane (spec Phase 9 item 8): a 360 × 480 pane, as `capture.ts` draws a target with
 * `pane`. Its steps reach the resource in the desktop window; `paneSteps` are taken in the pane once it is drawn.
 */
import type { CaptureTarget, Step } from "./targets.ts";

/** The narrow pane every resource is captured in. */
export const NARROW_PANE: [width: number, height: number] = [360, 480];

/** The first doc of the workspace, from the sidebar's Docs. */
const FIRST_DOC: Step[] = [
	{ store: ["yard:frame", JSON.stringify({ sidebarOpen: true })] },
	{ waitFor: "[data-view='home']" },
	{ clickIfPresent: "[data-sidebar='left'] [data-nav-section-fold='docs'][aria-expanded='false']" },
	{ click: "[data-sidebar='left'] [data-nav-kind-section='docs'] [data-nav-doc] a >> nth=0" },
	{ waitFor: "[data-doc-page] [data-doc-body] .paper-doc" },
];

/** A cycle on Plan, made unless an earlier shot made it, with a task in its backlog. */
const PLAN_CYCLE: Step[] = [
	{ waitFor: "[data-plan-page] [data-plan-new-cycle]" },
	{
		unless: [
			"[data-plan-dates]",
			[
				{ click: "[data-plan-new-cycle]" },
				{ fill: ["[data-plan-make='cycle'] input[placeholder='Cycle 12']", "Cycle 12"] },
				{ click: "[data-plan-make='cycle'] button[type='submit']" },
				{ waitFor: "[data-plan-dates]" },
			],
		],
	},
	{
		unless: [
			"[data-plan-task]",
			[
				{ fill: ["[data-plan-unplanned] input", "Export queue stalls on big files"] },
				{ press: "Enter" },
				{ waitFor: "[data-plan-task]" },
			],
		],
	},
];

/** A channel with a few messages, answered here: the stack has no conversation of its own. */
const CHANNEL = { id: "cnv_pane", workspaceId: "ws", kind: "channel", name: "backend", containerId: null, members: [], lastSeq: 3, lastReadSeq: 3, unread: 0, muted: false, lastMessageAt: null, createdAt: "2026-12-01T09:00:00Z" };
const CONVERSATION_MOCKS: NonNullable<CaptureTarget["mocks"]> = [
	{ path: "^/v1/workspaces/[^/]+/conversations$", method: "GET", body: [CHANNEL] },
	{ path: "^/v1/conversations/cnv_pane$", method: "GET", body: CHANNEL },
	{ path: "^/v1/conversations/cnv_pane/messages$", method: "GET", body: { messages: [], more: false } },
	{ path: "^/v1/conversations/cnv_pane/read$", method: "POST", body: { ok: true } },
];

const pane = (target: Omit<CaptureTarget, "pane" | "needsStack" | "as">): CaptureTarget => ({ ...target, pane: NARROW_PANE, needsStack: true, as: "alex" });

export const PANE_TARGETS: CaptureTarget[] = [
	// A project: its head on one line, the work tabs in a row under it, the chat under the work.
	pane({ id: "pane-project", path: "/:org/w/:workspace/c/:container", waitFor: "[data-view='container'] [data-project-header]" }),
	// The project's chat, opened from its head: most of the pane.
	pane({ id: "pane-project-chat", path: "/:org/w/:workspace/c/:container", waitFor: "[data-chat-over] [data-chat-composer-area]", paneSteps: [{ waitFor: "[data-project-chat-toggle]" }, { click: "[data-project-chat-toggle] button" }] }),
	pane({ id: "pane-project-plan", path: "/:org/w/:workspace/c/:container?tab=plan", waitFor: "[data-view='container'][data-project-view='plan'] [data-project-body]" }),
	pane({ id: "pane-doc", path: "/:org/w/:workspace", waitFor: "[data-doc-page] [data-doc-body] .paper-doc", docs: true, steps: FIRST_DOC }),
	pane({ id: "pane-sheet", path: "/:org/w/:workspace/canvases/main", waitFor: "[data-canvas] [data-bid]" }),
	pane({ id: "pane-cycle", path: "/:org/w/:workspace/plan", waitFor: "[data-plan-page] [data-plan-dates]", theme: "light", steps: PLAN_CYCLE }),
	pane({ id: "pane-task", path: "/:org/w/:workspace/plan", waitFor: "[data-plan-task-detail]", theme: "light", steps: PLAN_CYCLE, paneSteps: [{ waitFor: "[data-plan-task] > button" }, { click: "[data-plan-task] > button >> nth=0" }] }),
	pane({ id: "pane-repo", path: "/:org/w/:workspace/repos/atlas", waitFor: "[data-repo-overview]" }),
	pane({ id: "pane-repo-file", path: "/:org/w/:workspace/repos/atlas/file?path=README.md", waitFor: "[data-file-body]" }),
	pane({ id: "pane-file", path: "/:org/w/:workspace/files?editor", waitFor: "[data-file-workbench] [data-workbench-md-view], [data-file-workbench] [data-code-editor][data-ready='true'] .view-line" }),
	pane({ id: "pane-conversation", path: "/:org/w/:workspace/inbox?c=cnv_pane", waitFor: "[data-view='inbox'] [data-message-composer]", mocks: CONVERSATION_MOCKS }),
];
