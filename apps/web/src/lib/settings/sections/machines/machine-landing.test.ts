// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { machineLanding, withoutKeys } from "./machine-landing.ts";

const q = (s: string) => new URLSearchParams(s);

describe("an old address, on Org → Machines", () => {
	test("?connect (the old Connect a machine) opens + Add machine…, even before the list loads", () => {
		expect(machineLanding(q("connect"), null)).toEqual({ kind: "add", drop: ["connect"] });
		expect(machineLanding(q("connect=1"), { machineId: null, hostable: [] })).toEqual({ kind: "add", drop: ["connect"] });
	});

	test("?machine=&tab=hosting (the old ?runner=&runner-tab=hosting) opens its Hosting dialog once the runners load", () => {
		expect(machineLanding(q("machine=rn1&tab=hosting"), null)).toBeNull();
		expect(machineLanding(q("machine=rn1&tab=hosting"), { machineId: "rn1", hostable: ["rn1"] })).toEqual({ kind: "hosting", machineId: "rn1", drop: ["tab"] });
		expect(machineLanding(q("machine=rn1&tab=hosting"), { machineId: "rn1", hostable: [] })).toEqual({ kind: "drop", drop: ["tab"] });
	});

	test("the other runner tabs land on their row of the detail", () => {
		const facts = { machineId: "rn1", hostable: ["rn1"] };
		expect(machineLanding(q("machine=rn1&tab=agents"), facts)).toEqual({ kind: "row", selector: "[data-machine-agents]", drop: ["tab"] });
		expect(machineLanding(q("machine=rn1&tab=queue"), facts)).toMatchObject({ selector: "[data-machine-agents]" });
		expect(machineLanding(q("machine=rn1&tab=network"), facts)).toMatchObject({ selector: "[data-machine-direct]" });
		expect(machineLanding(q("machine=rn1&tab=security"), facts)).toMatchObject({ selector: "[data-machine-token]" });
		expect(machineLanding(q("machine=rn1&tab=general"), facts)).toMatchObject({ selector: "[data-machine-detail]" });
		expect(machineLanding(q("machine=rn1&tab=nope"), facts)).toEqual({ kind: "drop", drop: ["tab"] });
	});

	test("?tab=hosting on the list (the old /hosters) opens the one machine that hosts, or asks which", () => {
		expect(machineLanding(q("tab=hosting"), { machineId: null, hostable: ["rn1"] })).toEqual({ kind: "go", machineId: "rn1" });
		expect(machineLanding(q("tab=hosting"), { machineId: null, hostable: ["rn1", "rn2"] })).toEqual({ kind: "pick" });
		expect(machineLanding(q("tab=hosting"), { machineId: null, hostable: [] })).toEqual({ kind: "drop", drop: ["tab"] });
		expect(machineLanding(q("tab=agents"), { machineId: null, hostable: ["rn1"] })).toEqual({ kind: "drop", drop: ["tab"] });
	});

	test("nothing asked, nothing done; the params used leave the address", () => {
		expect(machineLanding(q("machine=rn1"), { machineId: "rn1", hostable: [] })).toBeNull();
		expect(withoutKeys(new URL("http://x/north/settings/machines?connect"), ["connect"])).toBe("/north/settings/machines");
		expect(withoutKeys(new URL("http://x/north/settings/machines?machine=rn1&tab=hosting"), ["tab"])).toBe("/north/settings/machines?machine=rn1");
	});
});
