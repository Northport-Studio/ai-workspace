import { afterEach, describe, expect, test } from "bun:test";
import { detailLine, failureCause, imageProgress, nextLine, type SetupEvent, setSetupSink, stepErrorCode, stepLine } from "./setup-steps.ts";

afterEach(() => setSetupSink(null));

describe("the setup as data (--json)", () => {
	test("every line a person reads is also an event, with the catalog error on the Next line", () => {
		const events: SetupEvent[] = [];
		setSetupSink((e) => events.push(e));
		stepLine("Docker", "failed", "Docker Desktop is not running");
		detailLine("open Docker Desktop and wait until it says Engine running");
		const line = nextLine('start Docker Desktop, then run "yard runner up"', "YRD-DOCKER-002");
		expect(line).toBe('Next: start Docker Desktop, then run "yard runner up" (Error YRD-DOCKER-002 · guide: https://useyard.app/docs/troubleshooting/docker-not-running)');
		expect(events).toEqual([
			{ type: "step", step: "Docker", n: 4, mark: "failed", detail: "Docker Desktop is not running" },
			{ type: "detail", text: "open Docker Desktop and wait until it says Engine running" },
			{
				type: "next",
				text: 'start Docker Desktop, then run "yard runner up"',
				error: { code: "YRD-DOCKER-002", title: "The container engine is not running", explain: expect.any(String), fix: "start-docker", guide: "https://useyard.app/docs/troubleshooting/docker-not-running", detail: null },
			},
		]);
	});

	test("a Next line without a catalog error stays as it was", () => {
		expect(nextLine("yard runner up --token <token>")).toBe("Next: yard runner up --token <token>");
	});

	test("failed steps and a service that did not come online carry a code", () => {
		expect(stepErrorCode("Token")).toBe("YRD-TOKEN-001");
		expect(stepErrorCode("Box image")).toBe("YRD-IMAGE-001");
		expect(stepErrorCode("Docker")).toBeNull();
		expect(failureCause({ exitCode: 78, logs: [], timedOut: false, waitSeconds: 90 }).code).toBe("YRD-TOKEN-001");
		expect(failureCause({ exitCode: null, logs: [], timedOut: true, waitSeconds: 90 }).code).toBe("YRD-ONLINE-001");
	});

	test("box image progress is read from docker build and pull output", () => {
		expect(imageProgress("#7 [ 3/12] RUN apt-get update")).toEqual({ done: 3, total: 12, unit: "steps" });
		expect(imageProgress("#9 [base 5/9] COPY yard.ts /opt/yard/")).toEqual({ done: 5, total: 9, unit: "steps" });
		expect(imageProgress("a1b2c3: Downloading [=====>    ]  312.4MB/504MB")).toEqual({ done: 312, total: 504, unit: "MB" });
		expect(imageProgress("Successfully tagged yard-box:latest")).toBeNull();
	});
});
