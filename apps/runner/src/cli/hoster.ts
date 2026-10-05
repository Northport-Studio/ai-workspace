/** `yard hoster …`: running a hoster (docs/hoster.md) on this machine. */
import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { loadConfig } from "../config.ts";
import { loadDevice } from "../device.ts";
import { hostExec } from "../exec.ts";
import { defaultWebUrl } from "../hoster/auth.ts";
import { hosterDir, HosterConfig, loadHosterConfig, saveHosterConfig, startHoster } from "../hoster/daemon.ts";
import { dockerAvailable, dockerCli, imageExists } from "../hoster/docker.ts";
import { PROXY_IMAGE } from "../hoster/proxy.ts";
import { runningInstance } from "../instance-lock.ts";
import { arg, DEFAULT_API_URL, fail, say } from "./util.ts";

const USAGE = `yard hoster — serve previews under a domain of your own

  yard hoster up --token <token> --domain <domain> [--api <url>] [--web <url>] [--listen <host:port>] [--tls off|manual --cert <f> --key <f>]
  yard hoster start        Serve with the saved settings (in this terminal)
  yard hoster status       The saved settings
  yard hoster doctor       DNS for yard.<domain> and *.<domain>, Docker and the proxy image, a runner on the same machine

DNS: yard.<domain> → this machine, *.<domain> → yard.<domain>. --tls off expects an https proxy in front.
--web is where visitors of team apps sign in (default: the API URL without a leading "api.").
Apps need Docker on this machine; the hoster then runs Traefik (${PROXY_IMAGE}) on the --listen address.`;

const dir = () => hosterDir(loadConfig().dataDir);

function serve(config: HosterConfig): Promise<number> {
	const dataDir = dir();
	const daemon = startHoster(config, { device: () => loadDevice(dataDir, hostExec), dataDir });
	say(`hoster serving ${config.domain} on ${config.listen} (tls ${config.tls}). Ctrl-C to stop.`);
	return new Promise((done) => {
		const check = setInterval(() => {
			const fatal = daemon.fatal();
			if (fatal) {
				clearInterval(check);
				daemon.stop();
				fail(fatal);
				done(78);
			}
		}, 500);
		for (const signal of ["SIGINT", "SIGTERM"] as const)
			process.on(signal, () => {
				clearInterval(check);
				daemon.stop();
				done(0);
			});
	});
}

/** A name resolves to these addresses (empty when it does not). */
async function lookup(name: string): Promise<string[]> {
	try {
		const { lookup: dns } = await import("node:dns/promises");
		return (await dns(name, { all: true })).map((a) => a.address).sort();
	} catch {
		return [];
	}
}

export async function hosterCommand(): Promise<number> {
	const action = process.argv[3];
	if (!action || action === "help" || action === "--help") {
		say(USAGE);
		return 0;
	}
	if (action === "up") {
		const parsed = HosterConfig.safeParse({
			apiUrl: (arg("api") ?? DEFAULT_API_URL).replace(/\/$/, ""),
			webUrl: arg("web") ? arg("web")!.replace(/\/$/, "") : undefined,
			token: arg("token"),
			domain: arg("domain"),
			listen: arg("listen") ?? undefined,
			tls: arg("tls") ?? undefined,
			cert: arg("cert") ? resolve(arg("cert")!) : undefined,
			key: arg("key") ? resolve(arg("key")!) : undefined,
		});
		if (!parsed.success) {
			fail(parsed.error.issues.map((i) => `--${i.path.join(".")}: ${i.message}`).join("; "));
			say(USAGE);
			return 1;
		}
		const config = parsed.data;
		// The token travels to the API: only over https, except to this machine itself.
		const api = new URL(config.apiUrl);
		if (api.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(api.hostname)) {
			fail("refusing a non-https API URL (the hoster token would travel in the clear)");
			return 1;
		}
		if (config.tls === "manual" && (!config.cert || !config.key || !existsSync(config.cert) || !existsSync(config.key))) {
			fail("--tls manual needs --cert and --key files");
			return 1;
		}
		mkdirSync(dir(), { recursive: true, mode: 0o700 });
		saveHosterConfig(dir(), config);
		return serve(config);
	}
	const config = loadHosterConfig(dir());
	if (!config) {
		fail("no hoster is set up here. Run: yard hoster up --token <token> --domain <domain> [--api <url>]");
		return 1;
	}
	if (action === "start") return serve(config);
	if (action === "status") {
		say(JSON.stringify({ api: config.apiUrl, web: config.webUrl ?? defaultWebUrl(config.apiUrl), domain: config.domain, listen: config.listen, tls: config.tls, dataDir: dir() }, null, 2));
		return 0;
	}
	if (action === "doctor") {
		let ok = true;
		const own = await lookup(`yard.${config.domain}`);
		const probe = `doctor-${Math.random().toString(36).slice(2, 8)}.${config.domain}`;
		const wild = await lookup(probe);
		say(`${own.length ? "✓" : "✗"} yard.${config.domain} → ${own.join(", ") || "does not resolve"}`);
		const same = wild.length > 0 && wild.join() === own.join();
		say(`${same ? "✓" : "✗"} *.${config.domain} (${probe}) → ${wild.join(", ") || "does not resolve"}${wild.length && !same ? " (not the same as yard.)" : ""}`);
		ok &&= own.length > 0 && same;
		const runner = runningInstance(loadConfig().dataDir);
		if (runner !== null) say(`! a runner runs on this machine too (pid ${runner}): previews and workspace files share a machine. Fine for a small install; keep them apart where you can.`);
		const docker = dockerCli();
		const hasDocker = await dockerAvailable(docker);
		say(hasDocker ? "✓ docker answers" : "✗ docker is not available (docker version): this hoster serves its own pages but cannot run apps");
		ok &&= hasDocker;
		if (hasDocker) say((await imageExists(docker, PROXY_IMAGE)) ? `✓ ${PROXY_IMAGE} is present` : `! ${PROXY_IMAGE} is not pulled yet; yard hoster start pulls it`);
		say(config.tls === "off" ? "! tls off: put an https proxy (or tunnel) in front of this port" : `✓ tls with ${config.cert}`);
		return ok ? 0 : 1;
	}
	fail(`unknown: yard hoster ${action}`);
	say(USAGE);
	return 1;
}
