// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { yardModules } from "@yard/shared/mod";
import { MODULE_PARTS, modulePart, modulesMissing, routePart } from "./modules.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const routes = join(here, "../../routes/(app)/[org]/w/[workspace]");

describe("Yard's modules", () => {
	test("every module the contract knows has its parts", () => {
		expect(modulesMissing()).toEqual([]);
		expect(Object.keys(MODULE_PARTS).sort()).toEqual([...yardModules()].sort());
	});

	test("each part is a page file and a route the router knows", () => {
		for (const parts of Object.values(MODULE_PARTS)) {
			for (const [part, load] of Object.entries(parts)) {
				const file = /import\("\.\/(.+?)"\)/.exec(load.toString())?.[1];
				expect(file && existsSync(join(here, file))).toBeTruthy();
				expect(existsSync(join(routes, part, "+page.svelte"))).toBe(true);
			}
		}
	});

	test("a route id names its part", () => {
		expect(routePart("/(app)/[org]/w/[workspace]/monitors/flows/[id]")).toBe("/monitors/flows/[id]");
		expect(routePart("/(app)/[org]/w/[workspace]")).toBe("/");
		expect(routePart("/(app)/[org]")).toBeNull();
		expect(routePart(null)).toBeNull();
	});

	test("a module draws the route's part, or its first", () => {
		expect(modulePart("yard:actions", "/(app)/[org]/w/[workspace]/actions/[action]/edit")?.key).toBe("/actions/[action]/edit");
		expect(modulePart("yard:actions", "/(app)/[org]/w/[workspace]/plan")?.key).toBe("/actions");
		expect(modulePart("yard:actions", null)?.key).toBe("/actions");
		expect(modulePart("yard:nope", null)).toBeNull();
	});
});
