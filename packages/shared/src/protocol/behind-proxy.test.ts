import { describe, expect, test } from "bun:test";
import { BehindConfigError, behindConfig, caddyConfig, coolifyDynamicPath, nginxConfig, runnerFileSlug, traefikFileConfig } from "./behind-proxy.ts";

const input = { domain: "apps.example.com", upstream: "127.0.0.1:8443", certResolver: "letsencrypt" };

describe("behind another proxy", () => {
	test("the Traefik file has a low-priority HostRegexp router, wildcard tls.domains and the upstream", () => {
		expect(traefikFileConfig(input)).toMatchInlineSnapshot(`
"# Yard hosting behind this proxy. Save as /data/coolify/proxy/dynamic/yard.yaml (Traefik's file provider reloads it).
# One wildcard domain goes to exactly one runner: *.apps.example.com -> 127.0.0.1:8443.
# Another runner on this server needs its own file, its own port and its own domain.
http:
  routers:
    yard-apps-example-com:
      rule: 'HostRegexp(\`^.+\\.apps\\.example\\.com$\`) || Host(\`apps.example.com\`)'
      priority: 1
      entryPoints:
        - https
      service: yard-apps-example-com
      tls:
        certResolver: letsencrypt
        domains:
          - main: apps.example.com
            sans:
              - "*.apps.example.com"
  services:
    yard-apps-example-com:
      loadBalancer:
        passHostHeader: true
        servers:
          - url: "http://127.0.0.1:8443"
"
`);
	});

	test("each runner gets its own file name, and the YAML uses the runner's actual listen address", () => {
		expect(runnerFileSlug("Build box #2")).toBe("build-box-2");
		expect(runnerFileSlug("../../etc")).toBe("etc");
		expect(runnerFileSlug("***")).toBeNull();
		expect(coolifyDynamicPath("Build box 2")).toBe("/data/coolify/proxy/dynamic/yard-build-box-2.yaml");
		expect(coolifyDynamicPath(null)).toBe("/data/coolify/proxy/dynamic/yard.yaml");
		const made = behindConfig("traefik", { ...input, upstream: "127.0.0.1:8444" }, "runner-b");
		expect(made.path).toBe("/data/coolify/proxy/dynamic/yard-runner-b.yaml");
		expect(made.text).toContain("Save as /data/coolify/proxy/dynamic/yard-runner-b.yaml");
		expect(made.text).toContain('url: "http://127.0.0.1:8444"');
		expect(made.text).not.toContain("8443");
		expect(behindConfig("nginx", input, "runner-b").path).toBe("/etc/nginx/conf.d/yard-runner-b.conf");
	});

	test("nginx and Caddy name the domain and the upstream", () => {
		expect(nginxConfig(input)).toContain("server_name .apps.example.com;");
		expect(nginxConfig(input)).toContain("proxy_pass http://127.0.0.1:8443;");
		expect(caddyConfig(input)).toContain("*.apps.example.com, apps.example.com {");
		expect(caddyConfig(input)).toContain("reverse_proxy 127.0.0.1:8443");
	});

	test("one block per domain; no resolver means none is written", () => {
		const text = traefikFileConfig([{ domain: "a.example.com", upstream: "172.17.0.1:8443" }, { domain: "b.example.org", upstream: "172.17.0.1:8443" }]);
		expect(text.match(/priority: 1/g)).toHaveLength(2);
		expect(text).not.toContain("certResolver");
	});

	test("invalid input is rejected, never written into the file", () => {
		for (const bad of [
			{ ...input, domain: "x`) || Host(`evil.com" },
			{ ...input, domain: "apps.example.com\nhttp:" },
			{ ...input, domain: "localhost" },
			{ ...input, upstream: "0.0.0.0:8443" },
			{ ...input, upstream: "8.8.8.8:8443" },
			{ ...input, upstream: "127.0.0.1:8443\n- url: x" },
			{ ...input, upstream: "127.0.0.1:99999" },
			{ ...input, entryPoint: "https\nfoo" },
			{ ...input, certResolver: "a b" },
		]) {
			expect(() => traefikFileConfig(bad)).toThrow(BehindConfigError);
			expect(() => nginxConfig(bad)).toThrow(BehindConfigError);
			expect(() => caddyConfig(bad)).toThrow(BehindConfigError);
		}
	});

	test("private ranges are accepted; the output holds no secret-looking field", () => {
		for (const upstream of ["127.0.0.1:8443", "10.0.0.5:8443", "172.17.0.1:8443", "192.168.1.2:8443"]) expect(() => traefikFileConfig({ ...input, upstream })).not.toThrow();
		for (const flavor of ["traefik", "nginx", "caddy"] as const) expect(behindConfig(flavor, input).text).not.toMatch(/token|secret|password|key\s*[:=]/i);
	});
});
