import { defineStory, type Story } from "../story.ts";
import ChartStory from "./ChartStory.svelte";

const stories: Story[] = [
	defineStory({
		component: "Chart",
		title: "Chart",
		section: "data",
		note: "line, bar, area, sparkline and donut on the --chart-* tokens; one Tab stop, arrows move the cursor, Enter selects; hover a legend entry to dim the rest; gaps in a series lift the pen",
		render: ChartStory,
		argTypes: {
			kind: { control: "select", label: "Kind", options: ["line", "bar", "area", "sparkline", "donut"] },
			stacked: { control: "boolean", label: "Stacked" },
			loading: { control: "boolean", label: "Loading" },
			series: { control: "number", label: "Series" },
		},
		args: { kind: "line", stacked: false, loading: false, series: 3 },
		presets: {
			Line: {},
			Bar: { kind: "bar" },
			"Stacked area": { kind: "area", stacked: true },
			Sparkline: { kind: "sparkline" },
			Donut: { kind: "donut", series: 4 },
			Loading: { loading: true },
		},
	}),
];

export default stories;
