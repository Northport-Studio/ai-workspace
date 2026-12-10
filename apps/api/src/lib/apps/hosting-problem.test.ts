import { describe, expect, test } from "bun:test";
import { hostingProblem } from "./lifecycle.ts";

describe("why a runner cannot run apps", () => {
	test("a proxy that did not start is said with its error, not as missing Docker", () => {
		const said = hostingProblem("edge-1", { docker: true, dockerReason: null, proxy: "down", lastError: "port 443 is taken by coolify-proxy: set RUNNER_HOSTING_LISTEN to another address." }, true);
		expect(said).toBe("Hosting on the computer edge-1 could not start: port 443 is taken by coolify-proxy: set RUNNER_HOSTING_LISTEN to another address. The computer retries by itself (yard server hosting doctor).");
		expect(said).not.toContain("Docker is not available");
	});

	test("missing Docker carries the runner's reason; an older runner sends none", () => {
		expect(hostingProblem("r", { docker: false, dockerReason: "docker is not on PATH", proxy: "off", lastError: null }, true)).toBe("The computer r cannot run apps: Docker is not available on it: docker is not on PATH (yard server hosting doctor).");
		expect(hostingProblem("r", { docker: false, proxy: "off", lastError: null }, true)).toBe("The computer r cannot run apps: Docker is not available on it (yard server hosting doctor).");
		// Nothing reported yet: the hello's capabilities decide.
		expect(hostingProblem("r", null, false)).toContain("Docker is not available");
		expect(hostingProblem("r", null, true)).toBeNull();
	});

	test("a proxy that is up or still starting blocks nothing", () => {
		expect(hostingProblem("r", { docker: true, proxy: "up", lastError: null }, true)).toBeNull();
		expect(hostingProblem("r", { docker: true, proxy: "starting", lastError: null }, true)).toBeNull();
		// Down with no error (stopped from outside): the start goes to the runner, which answers for itself.
		expect(hostingProblem("r", { docker: true, proxy: "down", lastError: null }, true)).toBeNull();
	});
});
