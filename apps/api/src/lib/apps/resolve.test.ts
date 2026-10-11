import { describe, expect, test } from "bun:test";
import { AppSpec } from "@yard/shared/protocol";
import { hostLabel, plannedHosts } from "./resolve.ts";

const web = AppSpec.parse({ kind: "service", start: "bun run dev", ports: [{ name: "web", port: 5173 }] });
const two = AppSpec.parse({ kind: "service", start: "bun run dev", ports: [{ name: "site", port: 3000 }, { name: "admin", port: 3001, visibility: "public" }] });
const db = AppSpec.parse({ kind: "database", engine: "postgres" });
const base = { app: "web", domain: "apps.example.com", https: true };

describe("plannedHosts", () => {
	test("a project's preview is <app>-<project>-<repo> under the domain", () => {
		expect(plannedHosts(web, { ...base, project: "docked-chat", repo: "atlas" })).toEqual([{ port: "web", portNumber: 5173, host: "web-docked-chat-atlas.apps.example.com", url: "https://web-docked-chat-atlas.apps.example.com", visibility: "team", kind: "domain" }]);
	});

	test("an app of the workspace itself is <app>-<workspace>, with the port's name when it has several", () => {
		expect(plannedHosts(web, { ...base, project: null, repo: null, workspace: "useyard" }).map((h) => h.host)).toEqual(["web-useyard.apps.example.com"]);
		expect(plannedHosts(two, { ...base, project: null, repo: null, workspace: "useyard" }).map((h) => [h.host, h.visibility])).toEqual([
			["web-site-useyard.apps.example.com", "team"],
			["web-admin-useyard.apps.example.com", "public"],
		]);
	});

	test("two repositories with an app of one name: the repository goes between app and workspace", () => {
		expect(plannedHosts(web, { ...base, project: null, repo: "atlas", workspace: "useyard" })[0]!.host).toBe("web-atlas-useyard.apps.example.com");
	});

	test("a database has no address, and neither has an app without a domain or an edge name", () => {
		expect(plannedHosts(db, { ...base, app: "db", project: null, repo: null, workspace: "useyard" })).toEqual([]);
		expect(plannedHosts(web, { ...base, domain: null, project: null, repo: null, workspace: "useyard" })).toEqual([]);
	});

	test("the edge alone: the label the port was given, under the edge's domain", () => {
		const hosts = plannedHosts(web, { ...base, domain: null, project: null, repo: null, workspace: "useyard", edge: { domain: "yrd.sh", https: true, label: (port) => (port === "web" ? "web-useyard" : null) } });
		expect(hosts).toEqual([{ port: "web", portNumber: 5173, host: "web-useyard.yrd.sh", url: "https://web-useyard.yrd.sh", visibility: "team", kind: "edge" }]);
	});

	test("the workspace's choice for previews opens what says nothing; a port that says team stays team", () => {
		const names = { ...base, project: "docked-chat", repo: "atlas", defaultVisibility: "public" as const };
		expect(plannedHosts(web, names)[0]!.visibility).toBe("public");
		const strict = AppSpec.parse({ kind: "service", start: "x", ports: [{ name: "web", port: 1, visibility: "team" }] });
		expect(plannedHosts(strict, names)[0]!.visibility).toBe("team");
		expect(plannedHosts(web, { ...names, defaultVisibility: "team" })[0]!.visibility).toBe("team");
	});

	test("a label longer than a DNS label is cut and made unique", () => {
		const label = hostLabel("web", null, "a-very-long-workspace-name-that-goes-on-and-on-and-on-past-the-limit", null);
		expect(label.length).toBeLessThanOrEqual(63);
		expect(label).toStartWith("web-a-very-long-workspace");
	});
});
