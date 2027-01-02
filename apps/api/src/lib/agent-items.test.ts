/** The flow format an agent is given is the one Yard reads: the example parses, and every kind it may use is named. */
import { expect, test } from "bun:test";
import { FlowBundleStep, FlowTrigger } from "@yard/shared/contract";
import { parseFlowYaml } from "../v1/automation-drafts.ts";
import { draftAutomationInstructions } from "./agent-items.ts";

const text = draftAutomationInstructions({ title: "Post the weather", slug: "weather", path: ".yard/automations/weather.flow", empty: true });
const example = /```yaml\n([\s\S]*?)\n```/.exec(text)![1]!;

test("the example in the instructions is a valid flow with a schedule, an input and a secret by name", () => {
	const { flow, problems } = parseFlowYaml(example, "site-check");
	expect(problems).toEqual([]);
	expect(flow!.triggers[0]).toMatchObject({ type: "schedule", cron: "0 8 * * *", timezone: "Europe/Berlin" });
	expect(flow!.inputs.map((i) => i.name)).toEqual(["url"]);
	expect(flow!.steps[0]).toMatchObject({ type: "script", secrets: ["WEBHOOK_URL"] });
});

test("every trigger and step kind of the schema is named, and nothing else is in the item's text", () => {
	const kinds = [...FlowTrigger.options, ...FlowBundleStep.options].map((o) => o.shape.type.value);
	expect(kinds.filter((k) => !text.includes(`\`${k}\``))).toEqual([]);
	expect(text).not.toContain("<!--");
});
