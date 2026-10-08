import type { ResolvedMcp } from "@yard/shared/protocol";
import { type BoxDriver, type BoxSpec, runInBox } from "./box/driver.ts";
import { prepareMcp } from "./agent/mcp.ts";
import { redact } from "./log.ts";

/**
 * "Test" on an MCP server: `initialize`, then `tools/list` once, **inside the workspace's box** (the network and
 * the commands an agent there would have). Its secrets reach the script through its environment only.
 */
const PROBE = `
import json, os, subprocess, sys, urllib.request
cfg = json.loads(sys.argv[1])
INIT = {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "yard", "version": "1"}}}
LIST = {"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}}
DONE = {"jsonrpc": "2.0", "method": "notifications/initialized"}

def answer(text, want):
    for line in text.splitlines():
        line = line[5:].strip() if line.startswith("data:") else line.strip()
        if not line.startswith("{"):
            continue
        msg = json.loads(line)
        if msg.get("id") == want:
            return msg
    return None

def http():
    headers = {name: os.environ[var] for name, var in cfg["headers"].items()}
    session = None
    def post(msg):
        nonlocal session
        h = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream", **headers}
        if session:
            h["Mcp-Session-Id"] = session
        req = urllib.request.Request(cfg["url"], data=json.dumps(msg).encode(), method="POST", headers=h)
        with urllib.request.urlopen(req, timeout=20) as res:
            session = res.headers.get("Mcp-Session-Id") or session
            return answer(res.read(4 << 20).decode("utf-8", "replace"), msg.get("id"))
    post(INIT)
    post(DONE)
    return post(LIST)

def stdio():
    env = dict(os.environ)
    for name, var in cfg["env"].items():
        env[name] = os.environ[var]
    p = subprocess.Popen([cfg["command"], *cfg["args"]], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env, text=True)
    def send(msg):
        p.stdin.write(json.dumps(msg) + "\\n")
        p.stdin.flush()
    def read(want):
        for line in p.stdout:
            found = answer(line, want)
            if found:
                return found
        return None
    try:
        send(INIT)
        read(1)
        send(DONE)
        send(LIST)
        return read(2)
    finally:
        p.kill()

try:
    res = http() if cfg["transport"] == "http" else stdio()
    if not res:
        print(json.dumps({"ok": False, "tools": [], "error": "The server did not answer tools/list."}))
    elif "error" in res:
        print(json.dumps({"ok": False, "tools": [], "error": str(res["error"].get("message", "error"))[:300]}))
    else:
        tools = [{"name": str(t.get("name", "")), "description": str(t.get("description", ""))[:300]} for t in res.get("result", {}).get("tools", [])]
        print(json.dumps({"ok": True, "tools": tools[:200], "error": None}))
except Exception as e:
    print(json.dumps({"ok": False, "tools": [], "error": (type(e).__name__ + ": " + str(e))[:300]}))
`;

export async function testMcp(driver: BoxDriver, spec: BoxSpec, server: ResolvedMcp): Promise<{ ok: boolean; tools: { name: string; description: string }[]; error: string | null }> {
	const { launches, env, secrets } = prepareMcp([server]);
	for (const secret of secrets) redact(secret);
	const launch = launches[0]!;
	const cfg = { transport: launch.transport, url: launch.url, command: launch.command, args: launch.args, headers: launch.headers, env: launch.env };
	const res = await runInBox(driver, spec, ["python3", "-c", PROBE, JSON.stringify(cfg)], { env, timeoutMs: 45_000 });
	try {
		const out = JSON.parse(res.stdout.trim().split("\n").pop() ?? "") as { ok: boolean; tools: { name: string; description: string }[]; error: string | null };
		// The server's answer could repeat a secret back: it does not go any further.
		if (out.error) for (const secret of secrets) out.error = out.error.split(secret).join("[redacted]");
		return out;
	} catch {
		return { ok: false, tools: [], error: res.code === 137 || res.code === 143 ? "The server took too long to answer." : "The server could not be reached." };
	}
}
