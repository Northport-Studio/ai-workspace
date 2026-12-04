/**
 * A runner on the runner link that runs nothing (docs/hosting.md): it records what it is asked and answers as a
 * healthy runner with hosting would, for the browser journeys of the Apps page and its environments. There is no
 * Docker in the test stack; containers, the proxy and certificates are covered by apps/runner/src/apps.test.ts.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadDevice } from "../apps/runner/src/device.ts";
import { hostExec } from "../apps/runner/src/exec.ts";
import { RunnerVault } from "../apps/runner/src/vault/index.ts";
import { signedEncryptionKey } from "../apps/runner/src/vault/keys.ts";
import { RUNNER_VERSION } from "../apps/runner/src/version.ts";
import { LINK_PROTOCOL_VERSION, LinkMessage } from "../packages/shared/src/protocol/index.ts";
import { until } from "./harness.ts";

/** A runner on the link that runs nothing: it records what it is asked and answers as a healthy one would. */
export class StandInRunner {
	calls: { method: string; params: any }[] = [];
	connected = false;
	/** Its id, once the API has made the row. */
	id: string | null = null;
	/** Its real vault code: it holds a key only once an admin grants it one, and opens what it is sent with that. */
	vault!: RunnerVault;
	readonly #vaultMethods = new Map<string, (params: any) => Promise<unknown>>();
	private ws!: WebSocket;

	/** `capabilities`: what it reports beyond a Linux server with Docker and hosting (another OS, remote runs). */
	constructor(
		private readonly hostname: string,
		private readonly capabilities: Record<string, unknown> = {},
	) {}

	async connect(apiUrl: string, token: string): Promise<void> {
		const dir = mkdtempSync(join(tmpdir(), "yard-e2e-hosting-"));
		const device = await loadDevice(dir, hostExec, { machineId: this.hostname, hostname: this.hostname });
		this.vault = new RunnerVault(dir, () => this.id);
		this.vault.register({ method: (name: string, run: (params: any) => Promise<unknown>) => this.#vaultMethods.set(name, run) } as never);
		const key = await this.vault.encryptionKey();
		const encryptionKey = await signedEncryptionKey(key, device.signMessage!);
		this.ws = new WebSocket(`${apiUrl.replace(/^http/, "ws")}/ws/runner`, { headers: { authorization: `Bearer ${token}` } } as never);
		const send = (message: unknown) => this.ws.send(JSON.stringify(message));
		const capabilities = { os: "linux", arch: "x64", hostname: this.hostname, cpus: 2, memBytes: 2 ** 31, docker: "27.0", gpu: [], display: false, driver: "docker", posixMode: "off", hosting: { docker: true, maxApps: 10 }, vault: true, ...this.capabilities };
		this.ws.addEventListener("open", () => send({ type: "hello", protocol: LINK_PROTOCOL_VERSION, version: RUNNER_VERSION, capabilities, instance: `e2e-${this.hostname}`, device: device.info, encryptionKey }));
		this.ws.addEventListener("message", async (event) => {
			const message = LinkMessage.parse(JSON.parse(String(event.data)));
			if (message.type === "challenge") send({ type: "proof", signature: await device.sign(message.nonce) });
			else if (message.type === "welcome") this.connected = true;
			else if (message.type === "ping") send({ type: "pong", t: message.t });
			else if (message.type === "rpc.req") {
				this.calls.push({ method: message.method, params: message.params });
				try {
					const own = this.#vaultMethods.get(message.method);
					send({ type: "rpc.res", id: message.id, ok: true, result: own ? await own(message.params) : this.answer(message.method, message.params as any) });
				} catch (err) {
					send({ type: "rpc.res", id: message.id, ok: false, error: { code: "refused", message: String((err as Error).message) } });
				}
			}
		});
		await until(`${this.hostname} is connected`, () => this.connected, (on) => on, 10_000);
	}

	private answer(method: string, p: any): unknown {
		const status = (state: string) => ({ instanceId: p.instanceId, state, error: null, sourceSha: p.source?.sha ?? null });
		switch (method) {
			case "hosting.configure":
				return { enabled: p.enabled, docker: true, proxy: p.enabled ? "up" : "off", ports: ["0.0.0.0:443"], certificate: "none", originCertificate: null, fingerprint: null, tunnel: "off", tunnels: null, maxApps: 10, lastError: null };
			case "app.start":
			case "app.restart":
				// The work goes on after the answer: "running" arrives as an event, as from a real runner.
				setTimeout(() => this.ws.send(JSON.stringify({ type: "event", name: "app.status", payload: status("running") })), 300);
				return method === "app.restart" ? { ...status("building"), rebuilt: true } : status("building");
			case "app.stop":
			case "app.reset":
			case "app.network.remove":
				return { ok: true };
			case "app.status":
				return { instances: p.instanceIds.map((id: string) => ({ instanceId: id, state: "running", error: null, sourceSha: null })) };
			case "app.logs":
				return { lines: [{ seq: 1, t: Date.now(), stream: "build", text: "installing" }, { seq: 2, t: Date.now(), stream: "run", text: "listening on 5173" }].filter((line) => line.seq > p.since) };
		}
		throw new Error(`unexpected ${method}`);
	}

	last(method: string): any {
		return this.calls.filter((call) => call.method === method).at(-1)?.params;
	}

	count(method: string): number {
		return this.calls.filter((call) => call.method === method).length;
	}

	close(): void {
		this.ws?.close();
	}
}
