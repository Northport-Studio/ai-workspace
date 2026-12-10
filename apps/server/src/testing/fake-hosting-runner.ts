import { LINK_PROTOCOL_VERSION, LinkMessage } from "@yard/shared/protocol";
import { tempDir } from "@yard/shared/testing";
import { loadDevice } from "../device.ts";
import { hostExec } from "../exec.ts";

/** A runner with hosting that runs nothing: it records what it is asked and answers as a healthy one would. */
export class FakeHostingRunner {
	calls: { method: string; params: any }[] = [];
	ws!: WebSocket;
	connected = false;
	private seq = 1;
	private pending = new Map<string, (v: any) => void>();
	built = new Map<string, string>();

	async connect(apiUrl: string, token: string) {
		const dir = tempDir("yard-fake-hosting-");
		const device = await loadDevice(dir, hostExec, { machineId: "hosting-box", hostname: "hosting-box" });
		this.ws = new WebSocket(`${apiUrl.replace(/^http/, "ws")}/ws/runner`, { headers: { authorization: `Bearer ${token}` } } as never);
		const send = (m: unknown) => this.ws.send(JSON.stringify(m));
		const capabilities = { os: "linux", arch: "x64", hostname: "hosting-box", cpus: 2, memBytes: 2 ** 31, docker: "27.0", gpu: [], display: false, driver: "docker", posixMode: "off", hosting: { docker: true, maxApps: 10 } };
		this.ws.addEventListener("open", () => send({ type: "hello", protocol: LINK_PROTOCOL_VERSION, version: "0.66.0", capabilities, instance: "fake-hosting", device: device.info }));
		this.ws.addEventListener("message", async (event) => {
			const m = LinkMessage.parse(JSON.parse(String(event.data)));
			if (m.type === "challenge") send({ type: "proof", signature: await device.sign(m.nonce) });
			else if (m.type === "welcome") this.connected = true;
			else if (m.type === "ping") send({ type: "pong", t: m.t });
			else if (m.type === "rpc.res") this.pending.get(m.id)?.(m);
			else if (m.type === "rpc.req") {
				this.calls.push({ method: m.method, params: m.params });
				try {
					send({ type: "rpc.res", id: m.id, ok: true, result: this.answer(m.method, m.params as any) });
				} catch (err) {
					send({ type: "rpc.res", id: m.id, ok: false, error: { code: (err as { code?: string }).code ?? "refused", message: String((err as Error).message) } });
				}
			}
		});
	}

	private answer(method: string, p: any): unknown {
		const status = (state: string) => ({ instanceId: p.instanceId, state, error: null, sourceSha: p.source?.sha ?? null });
		switch (method) {
			case "hosting.configure":
				return { enabled: p.enabled, docker: true, proxy: p.enabled ? "up" : "off", ports: ["0.0.0.0:443"], certificate: "none", originCertificate: null, fingerprint: null, tunnel: "off", tunnels: null, maxApps: 10, lastError: null };
			case "app.start":
			case "app.restart": {
				const rebuilt = this.built.get(p.instanceId) !== (p.source?.sha ?? "db");
				this.built.set(p.instanceId, p.source?.sha ?? "db");
				// The work goes on after the answer: "running" arrives as an event.
				setTimeout(() => this.emit("app.status", status("running")), 20);
				return method === "app.restart" ? { ...status("building"), rebuilt } : status("building");
			}
			case "app.stop":
			case "app.reset":
			case "app.network.remove":
				return { ok: true };
			case "app.status":
				return { instances: p.instanceIds.map((id: string) => ({ instanceId: id, state: "running", error: null, sourceSha: null })) };
			case "app.logs":
				return { lines: [{ seq: 1, t: Date.now(), stream: "build", text: "installing" }, { seq: 2, t: Date.now(), stream: "run", text: "listening on 3000" }].filter((l) => l.seq > p.since) };
			case "app.db.tables":
				return { tables: [{ schema: "public", name: "users", rows: 2 }] };
			case "app.db.rows":
				if (p.table !== "users") throw Object.assign(new Error("No table named that."), { code: "unknown_table" });
				return { columns: ["id", "email"], rows: [["1", "a@x.dev"]], truncated: false };
			case "app.db.query":
				if (/\b(insert|drop)\b/i.test(p.sql)) throw Object.assign(new Error("cannot execute in a read-only transaction"), { code: "refused" });
				return { columns: ["?column?"], rows: [["1"]], truncated: false };
		}
		throw new Error(`unexpected ${method}`);
	}

	emit(name: string, payload: unknown) {
		this.ws.send(JSON.stringify({ type: "event", name, payload }));
	}

	/** Calls the API over the link, as hosting's forward-auth does. */
	call(method: string, params: unknown): Promise<any> {
		const id = `f${this.seq++}`;
		return new Promise((resolve) => {
			this.pending.set(id, resolve);
			this.ws.send(JSON.stringify({ type: "rpc.req", id, method, params }));
		});
	}

	last(method: string): any {
		return this.calls.filter((c) => c.method === method).at(-1)?.params;
	}
}
