import { describe, expect, test } from "bun:test";
import { TurnCredentials } from "../agent/creds.ts";
import { gitToolingEnv } from "../git/tooling-env.ts";
import { DockerDriver } from "./docker.ts";
import type { BoxSpec } from "./driver.ts";

/** A runner started natively on Windows: host paths use `\`, paths inside the (Linux) box must not. */
const spec: BoxSpec = {
	id: "ws-ws_1",
	kind: "workspace",
	workspaceId: "ws_1",
	container: null,
	user: "yws-1",
	group: "yorg-1",
	uid: 62000,
	gid: 61000,
	home: "C:\\Users\\andre\\.yard\\home\\yws-1",
	workdir: "C:\\Users\\andre\\.yard\\home\\yws-1",
	runDir: "C:\\Users\\andre\\.yard\\run\\ws-ws_1",
	gpu: false,
	env: {},
	limits: {},
};

const driver = new DockerDriver("yard-box:latest", async () => ({ code: 0, stdout: "", stderr: "" }), undefined, () => null);

describe("paths inside a box use / on any platform", () => {
	test("git asks the askpass script at its path in the box", () => {
		expect(gitToolingEnv(driver, { token: "t" }).GIT_ASKPASS).toBe("/opt/yard/askpass.sh");
	});

	test("an agent turn's GitHub environment has git access and no token for gh", () => {
		const env = gitToolingEnv(driver, { token: "t" }, { gh: false });
		expect(env.YARD_GIT_TOKEN).toBe("t");
		expect(env.GIT_ASKPASS).toBe("/opt/yard/askpass.sh");
		expect(env).not.toHaveProperty("GH_TOKEN");
		expect(env).not.toHaveProperty("GITHUB_TOKEN");
		expect(gitToolingEnv(driver, { token: "t" }).GH_TOKEN).toBe("t");
	});

	test("a turn's credentials are unpacked under /run/yard in the box", () => {
		const creds = new TurnCredentials(driver, spec, "turn_1", () => {});
		expect(creds.boxDir).toBe("/run/yard/creds/turn_1");
	});
});
