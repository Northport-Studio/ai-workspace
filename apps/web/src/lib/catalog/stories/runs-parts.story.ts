import { defineStory } from "../story.ts";
import AgentChatsStory from "./AgentChatsStory.svelte";
import RunsPartsStory from "./RunsPartsStory.svelte";

// W41, W45: the Runs overview's parts.
const section = "stats";

export default [
	defineStory({
		component: "AgentChatsList",
		title: "AgentChatsList",
		section,
		note: "Runs › Chats: every agent run as its chat, those at work first with what they do right now, then the recent ones; a row opens the chat, its chip the task or automation it is about",
		render: AgentChatsStory,
		surface: "paper",
		argTypes: { state: { control: "select", label: "State", options: ["ready", "loading", "empty", "error"] } },
		args: { state: "ready" },
		presets: { Chats: {}, Loading: { state: "loading" }, Empty: { state: "empty" }, "Could not read": { state: "error" } },
	}),
	defineStory({
		component: "KpiTile",
		title: "KpiTile",
		section,
		note: "a KPI on the Runs overview (.p-stat): the value, its change against the period before (green when better, red when worse, with an arrow and words) and a sparkline; with onclick it filters the table under it",
		render: RunsPartsStory,
		surface: "paper",
		argTypes: { tone: { control: "select", label: "Change", options: ["good", "bad", "none"] }, active: { control: "boolean", label: "Chosen" } },
		args: { kind: "KpiTile", tone: "good", active: false },
		presets: { Better: {}, Worse: { tone: "bad" }, "Nothing to compare": { tone: "none" }, Chosen: { active: true } },
	}),
	defineStory({
		component: "RunsChart",
		title: "RunsChart",
		section,
		note: "Agent runs per day: stacked bars, Succeeded (chart 7) under Failed (chart 4), a legend, a tip with the date, counts and failure rate; Chart / Table shows the same numbers as rows, today first",
		render: RunsPartsStory,
		surface: "paper",
		argTypes: { mode: { control: "select", label: "Show as", options: ["chart", "table"] }, loading: { control: "boolean", label: "Loading" }, empty: { control: "boolean", label: "No runs" } },
		args: { kind: "RunsChart", mode: "chart", loading: false, empty: false },
		presets: { Chart: {}, Table: { mode: "table" }, Loading: { loading: true }, Empty: { empty: true, mode: "table" } },
	}),
	defineStory({
		component: "RunsTable",
		title: "RunsTable",
		section,
		note: "recent runs: Status, Run (#n, the bot mark for an agent's run, title), Project, Ran on (an offline machine quieter), Started · took; `list` is the phone's list",
		render: RunsPartsStory,
		surface: "paper",
		argTypes: { layout: { control: "select", label: "Layout", options: ["table", "list"] }, empty: { control: "boolean", label: "No runs" } },
		args: { kind: "RunsTable", layout: "table", empty: false },
		presets: { Table: {}, Phone: { layout: "list" }, Empty: { empty: true } },
	}),
	defineStory({
		component: "RunStatusLabel",
		title: "RunStatusLabel",
		section,
		note: "a run's state (RunStatus.svelte): the tone's icon and a word, Running turns; as a badge, plain or the icon alone",
		render: RunsPartsStory,
		surface: "paper",
		argTypes: {
			status: { control: "select", label: "Status", options: ["queued", "running", "succeeded", "failed", "warning", "cancelled", "moved"] },
			variant: { control: "select", label: "Variant", options: ["plain", "chip", "icon"] },
		},
		args: { kind: "RunStatusLabel", status: "running", variant: "plain" },
		presets: { Plain: {}, Chip: { variant: "chip" }, Icon: { variant: "icon" } },
	}),
	defineStory({
		component: "MachineMeter",
		title: "MachineMeter",
		section,
		note: "a machine on the Machines card (.p-machine): kind, name, where, online dot (Offline in words) and up to two meters that turn amber at 75% and red at 90%",
		render: RunsPartsStory,
		surface: "paper",
		argTypes: { online: { control: "boolean", label: "Online" } },
		args: { kind: "MachineMeter", online: true },
		presets: { Online: {}, Offline: { online: false } },
	}),
	defineStory({
		component: "PinsCard",
		title: "PinsCard",
		section,
		note: "the Pinned card (PinnedCard.svelte) on the Runs overview and the Pinned page: the person's pins, rows drag to a new place, something dropped on it is pinned",
		render: RunsPartsStory,
		surface: "paper",
		argTypes: { empty: { control: "boolean", label: "No pins" } },
		args: { kind: "PinsCard", empty: false },
		presets: { Pins: {}, Empty: { empty: true } },
	}),
];
