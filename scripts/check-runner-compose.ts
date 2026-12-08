/**
 * Coolify and Portainer deployments point at deploy/runner-compose.yml in the repository: it must stay what
 * `runnerCompose()` serves for the official API. Part of `bun run check:codegen`; `--write` brings it up to date.
 */
import { join } from "node:path";
import { REPO_COMPOSE_API, runnerCompose } from "../apps/api/src/lib/install-scripts.ts";

const file = join(import.meta.dir, "../deploy/runner-compose.yml");
const want = runnerCompose(REPO_COMPOSE_API);
if (process.argv.includes("--write")) await Bun.write(file, want);
else if ((await Bun.file(file).text()) !== want) {
	console.error("deploy/runner-compose.yml differs from runnerCompose(): run `bun run scripts/check-runner-compose.ts --write`");
	process.exit(1);
}
