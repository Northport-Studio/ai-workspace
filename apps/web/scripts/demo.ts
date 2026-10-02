/**
 * The whole product on one machine with nothing to install: the API on
 * in-memory Postgres, a stand-in GitHub, one runner with a scripted agent,
 * the seeded Northport organization, and the built web app.
 *
 *   bun run build:web && bun run demo [--port 4173]
 *
 * Nothing here is isolated or persistent: the runner uses the test-only
 * process driver (commands run as you, in a temp directory) and everything
 * is gone when it stops. For trying the product and for manual testing.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { serveBuild } from "./serve.ts";
import { bootDemoStack } from "./stack.ts";

const portArg = process.argv.indexOf("--port");
const port = portArg > -1 ? Number(process.argv[portArg + 1]) : 4173;
const build = join(import.meta.dir, "..", "build");
if (!existsSync(join(build, "200.html"))) {
	console.error("No web build found. Run `bun run build:web` first.");
	process.exit(1);
}

const config: { apiUrl?: string } = {};
const server = serveBuild(build, port, config);
const webUrl = `http://localhost:${server.port}`;
const stack = await bootDemoStack({ webUrl });
config.apiUrl = stack.apiUrl;

const { seeded } = stack;
console.log(`
Horus demo is running.

  Open       ${webUrl}/${seeded.org.slug}/w/${seeded.workspace?.slug ?? ""}
  Sign in    alex@northport.dev   (owner)
             hannah@northport.dev (member)
             sam@northport.dev    (admin, nothing connected yet)
  Password   ${seeded.password}

  API        ${stack.apiUrl}   (OpenAPI: ${stack.apiUrl}/v1/openapi.json)

The agent is scripted (no account needed) and GitHub is a local stand-in.
Verification codes and invite links are not emailed: read them at
${stack.apiUrl}/v1/test/outbox
Press Ctrl+C to stop; nothing is kept.
`);

const stop = async () => {
	await stack.stop();
	await server.stop(true);
	process.exit(0);
};
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
