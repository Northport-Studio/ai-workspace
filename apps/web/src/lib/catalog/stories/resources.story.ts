import { AgentLogo, UsageRing } from "@yard/shared/ui";
import { ENTITY_KINDS } from "@yard/shared/entity";
import { defineStory } from "../story.ts";
import CardStory from "./CardStory.svelte";
import DragHandleStory from "./DragHandleStory.svelte";
import DropZoneStory from "./DropZoneStory.svelte";
import SelectionMenuStory from "./SelectionMenuStory.svelte";
import ModelTagStory from "./ModelTagStory.svelte";
import PickerStory from "./PickerStory.svelte";
import ResourceStory from "./ResourceStory.svelte";
import TabsStory from "./TabsStory.svelte";
import UsagePopoverStory from "./UsagePopoverStory.svelte";
import RuleCardStory from "./RuleCardStory.svelte";
import ViewStateStory from "./ViewStateStory.svelte";

const section = "resources";
const kinds = [...ENTITY_KINDS] as string[];
const providers = ["claude", "codex", "cursor", "grok"];

export default [
	defineStory({
		component: "ResourceChip",
		title: "ResourceChip",
		section,
		note: "a reference inline: its kind says its icon, whether it drags and opens; the handle shows on hover",
		render: ResourceStory,
		argTypes: {
			kind: { control: "select", options: kinds },
			label: { control: "text" },
			size: { control: "select", options: ["sm", "md"] },
			state: { control: "select", options: ["default", "changed", "missing", "loading"] },
			removable: { control: "boolean" },
		},
		args: { as: "chip", kind: "doc", label: "Upload limits", size: "md", state: "default", removable: false },
		presets: {
			Doc: {},
			File: { kind: "file", label: "openapi.yaml" },
			Lines: { kind: "file-lines", label: "uploads.ts, lines 18 to 24" },
			Branch: { kind: "branch", label: "project/resumable-uploads" },
			Removable: { removable: true },
			Changed: { state: "changed" },
			Missing: { state: "missing" },
			Loading: { state: "loading" },
		},
	}),
	defineStory({
		component: "ResourceRow",
		title: "ResourceRow",
		section,
		note: "a reference as a row of a list or tree: nesting, a second line, a status, and a chevron on kinds that unfold",
		render: ResourceStory,
		argTypes: {
			kind: { control: "select", options: kinds },
			label: { control: "text" },
			meta: { control: "text", label: "Second line" },
			status: { control: "text", label: "Status word" },
			depth: { control: "range", min: 0, max: 4, step: 1 },
			selected: { control: "boolean" },
			current: { control: "boolean" },
			expanded: { control: "boolean" },
			trailing: { control: "boolean" },
		},
		args: { as: "row", kind: "file", label: "uploads.ts", meta: "", status: "", depth: 0, selected: false, current: false, expanded: false, trailing: false },
		presets: {
			File: {},
			"Nested, with a count": { depth: 2, trailing: true },
			Selected: { selected: true },
			Repository: { kind: "repo", label: "atlas-api", expanded: true },
			"Current project": { kind: "project", label: "Resumable uploads", meta: "3 repos, crew of 3 working", status: "Working", current: true, expanded: true },
		},
	}),
	defineStory({
		component: "Tabs",
		title: "Tabs",
		section,
		note: "strip for open tabs (each one a resource, so it drags), pill for a page's views, underline for sections, rail for a vertical list",
		render: TabsStory,
		argTypes: {
			variant: { control: "select", options: ["strip", "pill", "underline", "rail"] },
			closable: { control: "boolean" },
			add: { control: "boolean" },
		},
		args: { variant: "pill", closable: false, add: false },
		presets: { Strip: { variant: "strip", closable: true, add: true }, Pill: { variant: "pill" }, Underline: { variant: "underline" }, Rail: { variant: "rail" } },
	}),
	defineStory({
		component: "Picker",
		title: "Picker",
		section,
		note: "choose one or several from a button, with groups and search; opens from Open and closes on Escape or outside",
		render: PickerStory,
		argTypes: {
			items: { control: "select", options: ["models", "branches"] },
			multi: { control: "boolean" },
			search: { control: "boolean" },
			open: { control: "action", target: "open" },
		},
		args: { items: "models", multi: false, search: false, open: false },
		presets: { Models: {}, Branches: { items: "branches", search: true }, Several: { multi: true } },
	}),
	defineStory({
		component: "Card",
		title: "Card",
		section,
		note: "a panel with a head, body and foot; with a ref its head drags that thing",
		render: CardStory,
		argTypes: {
			title: { control: "text" },
			tone: { control: "select", options: ["neutral", "ok", "warn", "danger", "info"] },
			draggable: { control: "boolean" },
			actions: { control: "boolean" },
			footer: { control: "boolean" },
		},
		args: { title: "What survives a dropped connection", tone: "neutral", draggable: false, actions: false, footer: false },
		presets: { Plain: {}, "With actions": { actions: true, footer: true }, Draggable: { draggable: true }, Warning: { tone: "warn", title: "Needs you" } },
	}),
	defineStory({
		component: "AgentLogo",
		title: "AgentLogo",
		section,
		note: "the agent's mark: Claude, OpenAI for Codex, Cursor, X for Grok; colours are the --logo-* tokens",
		render: AgentLogo,
		argTypes: { provider: { control: "select", options: [...providers, "unknown"] }, size: { control: "range", min: 14, max: 48, step: 2 } },
		args: { provider: "claude", size: 20 },
		presets: Object.fromEntries(providers.map((provider) => [provider, { provider }])),
		tokens: ["--logo-claude", "--logo-openai", "--logo-cursor", "--logo-x"],
	}),
	defineStory({
		component: "ModelTag",
		title: "ModelTag",
		section,
		note: "who answered: logo, name, then model and effort; what is unknown is left out",
		render: ModelTagStory,
		argTypes: { provider: { control: "select", options: providers }, name: { control: "text" }, model: { control: "text" }, effort: { control: "text" } },
		args: { provider: "claude", name: "Claude", model: "Opus 5.5", effort: "high" },
		presets: { Claude: {}, Codex: { provider: "codex", name: "ChatGPT Astra", model: "Astra" }, "No effort": { effort: "" }, "Name only": { model: "", effort: "" } },
	}),
	defineStory({
		component: "UsageRing",
		title: "UsageRing",
		section,
		note: "how much is used, 24 in the composer and 36 in the popover; with no number it draws nothing",
		render: UsageRing,
		argTypes: { value: { control: "range", min: 0, max: 100, step: 1 }, label: { control: "text" }, size: { control: "select", options: ["24", "36"] } },
		args: { value: 62, label: "Context in this chat", size: 36 },
		presets: { Low: { value: 12 }, Half: { value: 62 }, "Near the limit": { value: 85 }, Full: { value: 98 }, "No data": { value: null } },
	}),
	defineStory({
		component: "RuleCard",
		title: "RuleCard",
		section,
		note: "a rule: an ordered list of agents dragged into its order, who may be added, In order or Agent picks, where it stands",
		render: RuleCardStory,
		argTypes: { changed: { control: "boolean" }, mode: { control: "select", options: ["in_order", "agent_picks"] } },
		args: { changed: false, mode: "in_order" },
		presets: { Workspace: {}, "Changed for this project": { changed: true }, "Agent picks": { mode: "agent_picks" } },
	}),
	defineStory({
		component: "UsagePopover",
		title: "UsagePopover",
		section,
		note: "the numbers behind the rings, per model and period, with /compact and /clear; opens from Open or the ring",
		render: UsagePopoverStory,
		argTypes: { context: { control: "range", min: 0, max: 100, step: 1 }, withPlans: { control: "boolean", label: "Subscriptions" }, open: { control: "action", target: "open" } },
		args: { context: 62, withPlans: true, open: false },
	}),
	defineStory({
		component: "DropZone",
		title: "DropZone",
		section,
		note: "the one look of a drop target: says what a drop will do or why not, and hands over the dropped items; drag the chip onto it",
		render: DropZoneStory,
		argTypes: { label: { control: "text" }, refusal: { control: "text" }, over: { control: "boolean" }, standalone: { control: "boolean" }, disabled: { control: "boolean" } },
		args: { label: "Drop to attach to this chat", refusal: "", over: false, standalone: false, disabled: false },
		presets: { "At rest": {}, Over: { over: true }, Refused: { over: true, refusal: "A file does not take a doc" }, "Standing alone": { standalone: true } },
	}),
	defineStory({
		component: "SelectionMenu",
		title: "SelectionMenu",
		section,
		note: "what selected lines and text offer: ask, start a project, attach, copy a reference; its chip drags the selection",
		render: SelectionMenuStory,
		argTypes: { about: { control: "text" } },
		args: { about: "these 2 lines" },
		presets: { Lines: {}, Text: { about: "this" } },
	}),
	defineStory({
		component: "DragHandle",
		title: "DragHandle",
		section,
		note: "the drag handle of a row that has no leading icon: shows on hover and focus",
		render: DragHandleStory,
		argTypes: {},
		args: {},
		presets: { "At rest": {} },
	}),
	defineStory({
		component: "ViewState",
		title: "ViewState",
		section,
		note: "loading, empty, error and offline get one treatment; offline shows the saved content and disables what cannot run",
		render: ViewStateStory,
		argTypes: { viewState: { control: "select", options: ["loading", "empty", "error", "offline", "ready"] }, runner: { control: "text", label: "Runner name" } },
		args: { viewState: "ready", runner: "" },
		presets: { Loading: { viewState: "loading" }, Empty: { viewState: "empty" }, Error: { viewState: "error" }, Offline: { viewState: "offline" }, "Offline, named runner": { viewState: "offline", runner: "build-box" }, Ready: {} },
	}),
];
