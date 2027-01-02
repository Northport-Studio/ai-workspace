#!/usr/bin/env bun
import { agentCommand } from "./cli/agent.ts";
import { checkCommand, installCommand } from "./cli/check.ts";
import { computerCommand } from "./cli/computer.ts";
import { configCommand } from "./cli/config-cmd.ts";
import { contextCommand, searchCommand } from "./cli/context.ts";
import { desktopCommand } from "./cli/desktop.ts";
import { directCommand } from "./cli/direct.ts";
import { enrollCommand } from "./cli/enroll.ts";
import { entityCommand } from "./cli/entity.ts";
import { hosterAlias } from "./cli/hoster.ts";
import { hostingCommand } from "./cli/hosting.ts";
import { isolateCommand } from "./cli/isolate.ts";
import { loginCommand, logoutCommand, whoamiCommand } from "./cli/login.ts";
import { machinesCommand } from "./cli/machines.ts";
import { runCommand } from "./cli/run.ts";
import { secretsCommand } from "./cli/secrets.ts";
import { featureCommand, modCommand } from "./cli/mod.ts";
import { layoutCommand } from "./cli/layout.ts";
import { addRemoveOrgCommand, adoptDataDirCommand, orgLayoutCommand } from "./cli/orgs.ts";
import { cliState, fail, jsonDone, say, selfArgv, startJson } from "./cli/runner-shared.ts";
import { serverCommand } from "./cli/server.ts";
import { listCommand, serviceCommand } from "./cli/service-cmd.ts";
import { setup } from "./cli/setup.ts";
import { start } from "./cli/start.ts";
import { doctorCommand, statusCommand } from "./cli/status.ts";
import { connectCommand, up } from "./cli/up.ts";
import { sayPathNotice, shadowedBy, update, updateGuardCommand } from "./cli/update-cmd.ts";
import { DEFAULT_API_URL, has } from "./cli/util.ts";
import { orgCommand, workspaceCommand } from "./cli/workspace.ts";
import { compiled } from "./compiled.ts";
import { loadConfig, validateDataDir } from "./config.ts";
import { shadowWarning } from "./update.ts";
import { RUNNER_VERSION } from "./version.ts";
import { runAsFromEnv } from "./windows/runas.ts";

const USAGE = `yard ${RUNNER_VERSION}

Getting started:
  yard connect [--server <url>] [--mode docker|direct] [--service] [--no-browser] [--json]
                                                  Connect this machine: it shows a code and a link; confirm them in the
                                                  browser and choose what it may do. yard commands then act as you, and,
                                                  if you chose it, it runs workspaces (just you, or organizations you run).
                                                  yard login and yard runner connect do the same.
  yard status [--json]                            Which Yard, who you are signed in as, and this computer

Usage:
  yard runner up [--token <token>] [--server <url>] [--mode docker|direct] [--home-root <folder>] [--service | --no-service]
                 [--install-docker | --no-install-docker] [--wait <seconds>] [--yes] [--verbose]
                                                  Set up this computer step by step, enrol it, and start it.
                                                  Asks for what is missing; run it again to carry on after a failure.
                                                  --verbose also shows Yard's log and what host commands said.
  yard runner setup [--rebuild]                   Check Docker (offers to install it on Linux) and build or pull the box image
  yard runner enroll --token <token> [--server <url>]
                                                  Register this machine with an API
  yard runner start [--debug]                     Connect and serve workspaces (in this terminal; also logged to <data-dir>/logs/runner.log).
                                                  --debug logs every git command with its timing and git's own trace
  yard runner service install | uninstall [--no-wait]
                                                  Keep this computer serving Yard in the background (launchd on macOS, systemd on Linux)
  yard runner service status [--json]             Is the service installed and running, is its link up, its last log lines
  yard runner service start | stop | restart [--no-wait]
                                                  Control the background service; start and restart follow it until it is online
  yard runner service logs [-f] [-n <lines>]      Show (or follow) Yard's log (the service's, or the file of one started in a terminal)
  yard runner list [--json]                       Every Yard service on this machine, with its data directory and state
  yard runner config show [--json]                This computer's settings and where each comes from
  yard runner config set token|mode|api|data-dir|home-root|debug|gpu|display <value> [--no-restart]
                                                  Change one setting; the service is restarted and followed until online.
                                                  gpu auto|off|"<name>" and display auto|on|off report the GPU and desktop
                                                  session by hand when detection misses them (direct mode)
  yard runner direct set --listen <host:port> [--cert <file> --key <file>]
                                                  Serve browsers on this computer's own address (an org admin sets the URL on the Computers page)
  yard runner direct off                          Stop serving browsers directly
  yard runner hosting status | doctor             This computer's hosting (turned on in its settings in Yard): what it reports,
                                                  and DNS, the TXT record, Docker, ports and the edge tunnel checked
  yard runner hosting set [--listen <host:port>] [--cert <file> --key <file>] [--acme-email <email>] [--dns-token-file <file>]
                                                  Hosting's settings that stay on this machine
  yard connect --add                              Workspaces only, for a computer already set up: serve more organizations
  yard connect --no-start                         Save what was confirmed; Yard starts with its service or container
  yard runner add-org <org-id> <token>            Add an organization to this computer: it serves it too, within seconds, no restart.
                                                  Again for an org already added: checks both tokens and replaces a stale one (--replace for a live one)
  yard runner remove-org <org-id>                 Stop serving an organization; its data stays under <data-dir>/orgs/<org-id>
  yard runner org-layout rollback                 Restore the state taken before the per-org layout (stop Yard first,
                                                  then start the previous version)
  yard runner layout status [<workspace-id>]      Which project homes are on layout v2, from their backups [--org <id>]
  yard runner layout rollback <workspace-id>      Put a project home back to layout v1 from its backup (stop Yard first) [--org <id>]
  yard runner layout prune-backups [--confirm]    Delete layout v2 backups older than 30 days (without --confirm: only list them;
                                                  stop Yard first) [--org <id>]
  yard runner doctor                              Check this machine can host workspaces
  yard runner doctor --fix                        Check git, git-lfs and an agent CLI (direct mode), and offer to install what is missing
  yard runner check [--mode docker|direct] [--json]
                                                  What this computer has and lacks to host workspaces, each with its error code and guide
  yard runner install docker|git|python|wsl [--yes] [--json]
                                                  Install what check found missing (winget, the Docker Desktop download, get.docker.com)
  yard runner config set control ask|approved|org What Yard may do on this computer without asking you (local control)
  yard runner config set auto-update on|off       The desktop app: install signed updates by themselves (on), or only offer them (off)
  yard runner status                              Show the saved configuration
  yard runner adopt-data-dir --yes                Let the next computer to connect claim this data directory (it belonged to another one)
  yard runner adopt-data-dir --org <id> --yes     The same for one added org's directory (<data-dir>/orgs/<id>)
  yard update [--check] [--force]                 Install the newest build (from the API this machine is enrolled with, else api.useyard.app)
                                                  and restart every Yard service on this machine. --force installs it again
  yard version

Running your own Yard:
  yard server [--runner] [--data-dir <dir>] [--port 8080] [--api-port 8787] [--host 127.0.0.1] [--public-url <url>] [--api-url <url>]
                                                  The whole instance (API, web app, database) on this machine; --runner also runs
                                                  workspaces on it.
                                                  yard server --help for every option (docs/self-hosting.md)

  One computer serves many organizations (yard runner add-org). A machine rarely needs to be more than one computer;
  for an advanced setup with several, every yard runner command takes --data-dir <path> to pick one, each with its
  own service (default: /var/lib/yard as root on Linux, ~/.yard otherwise).

Working with Yard:
  yard login --with-key                           Sign in with an API key from stdin or YARD_API_KEY (CI; otherwise: yard connect)
  yard logout | yard whoami [--json]
  yard org list | yard org use <slug>
  yard workspace list [--json]                    Workspaces in the current organization
  yard workspace status <ws> [--json]
  yard workspace shell <ws> [--project <slug>]    A shell in the workspace's box, here
  yard workspace pull <ws> [path] [--to dir]      Copy files from the workspace
  yard workspace push <ws> <local> [path]         Copy text files into the workspace (changes there are merged)
  yard entity list [--kind k] [--json] --workspace <ws>
                                                  Entities: docs, chats, monitors, projects, tasks, what mods add
  yard entity get <id> | yard entity delete <id>  (--workspace, or $YARD_WORKSPACE in a box)
  yard entity set <id> <Component> <json>         Set one component: yard entity set stat:ent_… Title '{"text":"MRR"}'
  yard search "<words>" [--kinds doc,task,…]      Search the workspace; prints each thing's key for --context
  yard mod list | show | on | off | run | draft | setup | secret | connect | webhooks | report | add | remove
                                                  The project's mods (add-ons such as Jira): yard mod help for each
  yard feature list | on <feature> | off <feature> | inherit <feature>
                                                  Settings › Features: Insights, Feedback, Preview, Research, Photos
  yard agent list | show <agent> | run <agent> "<task>" [--project <slug>] [--context <key>]…
                                                  The workspace's agents, and giving one a task
  yard context list | add | forget --project <slug> | preview <key>…
                                                  What a project was given, and what context would cost in tokens
  yard computer list | show <name>                The computers you and the organization can use, what each has and runs
  yard machines add <name> --code <code> [--host <host>] [--region <region>]
                                                  Add this machine (or a server) with a code from Settings → Machines
  yard machines check [<name>] | list [--json]    Are the organization's machines online, with room on their disks
  yard run [--on <machine>] [--tests] [--project <id>] -- <command…>
                                                  Run a command on a machine of the organization (yard.toml [runs]), or here
  yard secrets set <NAME> [--project <p>] | list  A project's secrets: the value from stdin or typed, sealed here; list shows names only
  (These take --workspace <ws>, or $YARD_WORKSPACE in a box. Add --json for the API's answer.)

Hosting apps: turn on Hosting in a computer's settings in Yard (Computers); see yard runner hosting --help.

Modes (how this computer runs workspaces):
  docker   (default, recommended) every workspace runs in its own container.
  direct   (discouraged) no containers: agents, terminals and repository code
           run as processes on this machine. Asks for confirmation; --yes skips it.

Several computers on one machine (say one per organization): give each its own data directory. yard runner up offers
that when this machine is already set up and the token is another computer's; start and up never run two on one
data directory.

--server defaults to YARD_SERVER, then the server this machine last connected to, then the official ${DEFAULT_API_URL};
give it only for a self-hosted Yard (a bare host is fine: --server yard.example.com).
Settings come from the environment (YARD_SERVER, RUNNER_TOKEN, RUNNER_DATA_DIR, …; see docs/runner.md).
`;

/** Commands that belong to `yard runner`. Given on their own they still work: that is how `yard-runner` was used. */
const RUNNER_COMMANDS = new Set(["up", "connect", "setup", "enroll", "start", "service", "doctor", "status", "direct", "hosting", "adopt-data-dir"]);

async function main(): Promise<number> {
	// `yard __runas`: one command as a workspace account (windows/runas.ts), started by the runner itself.
	if (process.argv[2] === "__runas") return runAsFromEnv();
	// `yard hoster …` from before hosting was part of the runner: says where it went, and runs that.
	if (process.argv[2] === "hoster") {
		const moved = hosterAlias();
		if ("code" in moved) return moved.code;
		process.argv.splice(2, process.argv.length - 2, ...moved.argv);
	}
	// `yard login` and `yard runner connect` are `yard connect`; `yard login --with-key` keeps its path for CI.
	if (process.argv[2] === "login" && !has("with-key")) process.argv[2] = "connect";
	const top = process.argv[2];
	// `yard status` is the overview; `yard runner status` stays the runner's JSON.
	const overview = top === "status";
	// Working with an instance from a terminal: src/cli/.
	if (top === "login" && has("with-key")) return loginCommand();
	if (top === "logout") return logoutCommand();
	if (top === "whoami") return whoamiCommand();
	if (top === "desktop") return desktopCommand();
	if (top === "server") return serverCommand(selfArgv);
	if (top === "org") return orgCommand();
	if (top === "workspace" || top === "ws") return workspaceCommand();
	if (top === "entity" || top === "entities") return entityCommand();
	if (top === "mod" || top === "mods") return modCommand();
	if (top === "feature" || top === "features") return featureCommand();
	if (top === "computer" || top === "computers") return computerCommand();
	if (top === "machines" || top === "machine") return machinesCommand();
	if (top === "run") return runCommand();
	if (top === "secrets" || top === "secret") return secretsCommand();
	if (top === "agent" || top === "agents") return agentCommand();
	if (top === "context") return contextCommand();
	if (top === "search") return searchCommand();
	if (top === "runner" && (!process.argv[3] || process.argv[3] === "--help" || process.argv[3] === "help")) {
		say(USAGE);
		return 0;
	}
	// `yard runner <command> …` and the older `yard-runner <command> …` are the same thing.
	if (top === "runner") process.argv.splice(2, 1);
	else if (top && !RUNNER_COMMANDS.has(top) && !["version", "--version", "-v", "update", "help", "--help", "-h"].includes(top)) {
		fail(`unknown command: ${top}`);
		say(USAGE);
		return 1;
	}
	// `--data-dir <path>` picks the runner for every command: read before any loadConfig(), and taken out of argv so
	// positional arguments stay where they were.
	const at = process.argv.indexOf("--data-dir");
	if (at > -1) {
		const given = process.argv[at + 1];
		process.argv.splice(at, 2);
		const checked = validateDataDir(given ?? "");
		if ("error" in checked) {
			fail(checked.error);
			return 1;
		}
		process.env.RUNNER_DATA_DIR = checked.dir;
		cliState.dataDirGiven = true;
	}
	const command = process.argv[2];
	switch (command) {
		case "version":
		case "--version":
		case "-v": {
			if (has("json")) {
				// For the install script: this build, and another yard that would run instead of it.
				const shadow = await shadowedBy();
				say(JSON.stringify({ version: RUNNER_VERSION, path: compiled ? process.execPath : null, shadowedBy: shadow, warning: shadow ? shadowWarning(shadow.path, shadow.version) : null }));
				return 0;
			}
			say(RUNNER_VERSION);
			sayPathNotice();
			return 0;
		}
		case "doctor":
			return doctorCommand();
		case "status":
			return statusCommand(overview);
		case "adopt-data-dir":
			return adoptDataDirCommand();
		case "org-layout":
			return orgLayoutCommand();
		case "layout":
			return layoutCommand();
		case "add-org":
		case "remove-org":
			return addRemoveOrgCommand(command);
		case "update-guard":
			return updateGuardCommand();
		case "check":
			startJson();
			return jsonDone(await checkCommand());
		case "install":
			startJson();
			return jsonDone(await installCommand());
		case "setup":
			startJson();
			return jsonDone((await setup(loadConfig(), has("rebuild"))) ? 0 : 1);
		case "direct":
			return directCommand(loadConfig());
		case "hosting":
			return hostingCommand(loadConfig());
		case "enroll":
			return enrollCommand();
		case "up":
			startJson();
			return jsonDone(await up());
		case "connect":
			startJson();
			return jsonDone(await connectCommand());
		case "list":
			return listCommand();
		case "config":
			return configCommand();
		case "isolate":
			return isolateCommand();
		case "update":
			return update(loadConfig());
		case "service":
			return serviceCommand();
		case "start":
			return start(loadConfig());
		default:
			say(USAGE);
			return command && !["help", "--help", "-h"].includes(command) ? 1 : 0;
	}
}

process.exit(await main());
