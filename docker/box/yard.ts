#!/usr/bin/env bun
// @ts-nocheck — runs inside the box image, not in any workspace tsconfig; the runner embeds it as a file.
/**
 * `yard` inside a Yard box: this workspace (and, in a project's box, this
 * project) for the person whose terminal or agent turn it runs in.
 *
 *   yard whoami
 *   yard repo list
 *   yard project list
 *   yard project create --title "<title>" [--instructions <file>|-] [--repo <repo>[@<branch>]]… [--base <branch>] [--attach <path>]…
 *   yard project message <project> (--file <path> | -) [--no-wake]
 *   yard chat list
 *   yard chat message <chat|doc:<id>|project:<slug>> (--file <path> | -) [--no-wake]
 *   yard chat message agent:<name> (--file <path> | -) [--attach <path>]…
 *   yard crew run <rule> "<task>"|--file <path>|- [--agent <name>] [--role <role>] [--wait [--timeout <seconds>]] [--key <key>]
 *   yard crew status [<child>] | cancel <child>
 *   yard agent list
 *   yard agent call <agent> --task <file>|- [--computer <name>|any] [--wait [--timeout <seconds>]] [--key <key>]
 *   yard project note <project> --title "<title>" (--file <path> | -)
 *   yard worktree list [--project <name>]
 *   yard worktree add <repo> [--base <branch>] [--readonly] [--project <name>]
 *   yard worktree fetch [<repo>] [--project <name>]
 *   yard git push [--project <name>]
 *   yard app list | start | stop | restart | reset | logs | links | db | config | ticket
 *   yard preview [<port>]
 *   yard context [show | add <path>…]
 *   yard criteria [tick <n> [--note "…"] | open <n> "<reason>"]
 *   yard spec status [done | draft]
 *   yard goal show | iteration | project add "<title>" --plan <file> | section "<heading>" | update --health <h> --text "<text>"|- | repo <repo> [--branch <b>] | met [--tag <tag>] [--goal <slug>]
 *   yard check -- <command…>
 *   yard tests config show|set | baseline <repo> | compare <repo> | base <repo>
 *   yard run [--memory [<size>]] [--timeout <minutes>] -- <command…>
 *   yard edit [--file <path>]   (checked edits to many files; works without a session, see yard-edit.ts)
 *   yard pg start | stop | reset | url
 *   yard redis start | stop | reset | url
 *   yard android setup | start | shot -o <file.png> | install-expo-go [--sdk <n>] | stop
 *   yard feedback ["<title>"] --details "<text>" [--area environment]
 *   yard feedback connect
 *   yard needs set desktop [--os windows|macos|linux] [--real-screen] [--gpu] [--kvm] --why "<text>" | show
 *   yard remote runners | run [--timeout <minutes>] -- <command…> | status [<run>] | cancel <run>
 *   yard computers (= yard remote runners; yard remote computers too)
 *   yard flow list | show <id> | create <file.json> [--draft] [--source <repo>:<path>]… | update <id> <file.json> [--source <repo>:<path>]… | run <id> [--env <name>] | runs <id>
 *   yard cron list | show <id> | create <file.json> [--draft] [--source <repo>:<path>]…
 *   yard env list | set <environment> <NAME> [<value>|-] [--secret] [--create [--draft] [--source <repo>:<path>]…]
 *   yard insight list | add "<question>" [--source <name>] [--viz …] | ask --sql "<query>" --title "<title>" [--viz …]
 *   yard incident list | show <inc_…> | update <inc_…> <status> "<text>" | postmortem <inc_…> [--brief]
 *
 * It holds no API key and makes no network call. It leaves a request in
 * `$YARD_RUN_DIR/cli/`, the runner relays it to Yard over its own link
 * (`apps/runner/src/box/cli-relay.ts`), and Yard answers for the person and
 * workspace `$YARD_BOX_SESSION` names, and nothing else. `--json` prints the
 * answer as one line of JSON.
 */
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";

const USAGE = `yard — this Yard workspace, from inside its box

  yard whoami                                    who this shell or agent acts as, and where
  yard repo list                                 repositories mounted in the workspace
  yard project list                              open projects, sub-projects indented under their parent
  yard project family                            this project's parent, siblings and sub-projects, with state and branch
  yard project create --title "<title>" [--instructions <file>|-] [--repo <repo>[@<branch>]]… [--base <branch>] [--attach <path>]… [--parent <project>|--top-level]
                                                 a sub-project of this project (or of --parent; --top-level: of
                                                 nothing), set up but not started: its spec draft is the instructions
                                                 (a file, or - for stdin). Each repository gets a new branch of its own from
                                                 the parent's branch (pushed first) while that is not merged, else from
                                                 <base> (default: its main branch here, fetched first). --repo defaults
                                                 to this project's repositories; its linked blocks go with it. Prints the
                                                 new project's name and URL. Sub-projects are projects of their own,
                                                 not crew children
  yard project create --batch <file.jsonl|-> [--parent <project>] [--base main]
                                                 many sub-projects in one call (up to 100 a turn): one JSON object per
                                                 line, {"title", "instructions", "repos"?}; none of them starts
  yard project message <project> (--file <path> | -) [--no-wake]
                                                 a message to another project's agent, in its chat, marked as from
                                                 this project. It starts that agent on it (after its current turn when
                                                 busy); --no-wake only delivers it. A project not started yet only gets it
  yard comments list [--all]                     comments people left on lines of this project's diff (the Changes tab):
                                                 each thread's id, repo, path:line, side, the line as it read, whether it
                                                 is outdated (the line changed since), and who said what. --all: resolved too
  yard comments resolve <cth_…> [--note "<what was done>"]
                                                 resolve a thread once you addressed it; --note answers in it first, as
                                                 you. People see it resolved by you in the Changes tab
  yard comments reply <cth_…> "<text>"           answer in a thread without resolving it (a question, or why not)
  yard task list [--all]                         the tasks this project works on (started from it or linked to it;
                                                 every task in the workspace's box): open ones, --all: done too
  yard task add "<title>" [--body "<text>"] [--agent <name>|--rule <name>] [--when-free]
                                                 a new task in the workspace, handed to an agent or a crew rule;
                                                 --when-free: Tickets starts it once that agent is free
  yard task show <T-42>                          one task: its notes, cycle, week, due date, comments and what is attached
  yard task update <T-42> [--status todo|doing|review|done|dropped] [--note "<text>"]
                                                 move a task on; --note comments on it as you
  yard task comment <T-42> "<text>"              comment on a task (people see it on the Plan page)
  yard item show <KEY-n>                         an item: its status and its description (the markdown people see at
                                                 the top of the item page), with the version it is at
  yard item create "<title>" [--file <md>|-] [--start]
                                                 a new task in this project with the file as its description; this
                                                 chat is attached to it. --start: an agent starts on it at once
  yard item attach <KEY-n>                       make this chat the chat of that task too
  yard automation create "<title>"               an empty draft automation, off, attached to this chat; prints the
                                                 folder to write it in and the format
  yard item describe <KEY-n> (--file <md>|-) [--base <version>]
                                                 save a new version of the item's description; with --base, refused
                                                 when someone saved a newer one since (read it again first)
  yard research search "<words>" [--layer foundation|topic|deep] [--category <A/B>]
                                                 the research this project may use: its own, shared with it and the
                                                 org's. Search it before planning; agents see only what may be cited
  yard research list [--scope mine|shared|org] [--layer …] [--category <A/B>]
                                                 research by scope (default: this project's own), stale ones marked
  yard research show <res_…|title> [--depth overview|details|deep]
                                                 one research doc: overview is its headings, details the doc and
                                                 sources, deep adds related research. Recorded as used by this run
  yard research new "<title>" (--file <md>|-) [--category <A/B>] [--summary "<text>"] [--tag <tag>]…
                    [--source "<title> | <authors, year> | <what it shows> <url>"]…
                    [--layer foundation|topic|deep] [--scope project|org] [--refresh-days <n>]
                                                 file new research in this project (--scope org: in the org's research
                                                 library, made in this project). Only the title and the text are needed;
                                                 give the sources it rests on (the title and link alone will do)
  yard research update <res_…|title> (--file <md>|-) [--source …]… [--summary "<text>"] [--category <A/B>]
                                                 a new version of the doc; --source replaces its sources
  yard research cite <res_…|title> [--item <T-42>|--file <path>]
                                                 record that this work used it, for an item or a file it went into
  yard research share <res_…|title> --scope project|projects [--to <project>]… [--pinned]
                                                 who may use it: only here, or the projects named (--pinned: they keep
                                                 the version shared now). For the whole org, move it in the Research page
  yard research example add <res_…|title> --kind scene|model|animation|material|shader|web|test|other
                    --title "<title>" --dir <folder> [--entry <file>] [--viewer auto|three|web|files|<mod>/<view>]
                                                 copy a folder of this project into a built example of that research
                                                 (an example.json in it gives params, measurements, citations, entry,
                                                 viewer). Any file opens: models (glTF, OBJ, STL, PLY, FBX, DAE, 3MF,
                                                 PCD) in 3D, HTML in a sandbox, CSV/TSV as a table and chart, JSON as a
                                                 tree, .ipynb as saved cells (never run), images, video, audio, PDF,
                                                 Markdown and code as previews, anything else as a file list.
                                                 A playground is an index.html with its libraries in the folder (no
                                                 network); it gets params from yard.on("data") and may post
                                                 {type:"yard:measure",name,value,unit} and {type:"yard:log",text}
                                                 to parent, shown live in the inspector
  yard conversation read <cnv_…> [--before <n>] [--thread <msg_…>] [--limit 50]
                                                 older messages of the conversation you were @-asked in (only ones
                                                 the person who asked is in); your answer's "Read:" line names them
  yard proposal project|change --file <json>     propose a project (or a change to someone else's project) in that
                                                 conversation; nothing happens until a person confirms it
  yard proposal update <prp_…> --file <json>     new fields for a waiting proposal (all of them); the card shows a diff
  yard doc create "<title>" [--file <page.md>|-]  make a doc in Docs, with the page in the file (Markdown). Answers
                                                 with its id, its file and the link to put in your reply
  yard doc edit <doc> --after <file|-> [--before <file>]
                                                 edit a doc: --before's text becomes --after's (it may be copied
                                                 from the doc's file, title line included). Applied at once when the
                                                 person asked in the doc's chat or named the doc, else proposed for
                                                 Accept; without --before it is added after this turn's previous edit
                                                 (else at the end). Says which it was
  yard worktree order <repo>… [--project <name>]  the order they deploy and merge in, first first
  yard chat list                                 the chats you may write to: id, what each is about, status
  yard chat message <chat|doc:<id>|project:<slug>> (--file <path> | -) [--no-wake]
                                                 a message to another chat of the workspace (a doc's or a
                                                 project's), shown there as from this chat. It
                                                 starts that chat's agent on it; --no-wake only delivers it
  yard chat message agent:<name> (--file <path> | -) [--attach <path>]…
                                                 from an agent's turn: a message to another of the workspace's agents, in
                                                 this chat, with files of where the chat works. It runs when this turn
                                                 ends, and its reply wakes you, up to the workspace's limit of messages
                                                 between agents since a person last wrote
  yard crew run <rule> "<task>"|--file <path>|- [--agent <name>] [--role <role>] [--wait [--timeout <seconds>]] [--key <key>]
                                                 from an agent's turn: a child chat that does the task through the
                                                 workspace's rule. It gets only the task, not this chat's history. --agent
                                                 picks one from the rule's list. --key makes a retry return the same
                                                 child. --wait waits for it (10 minutes, or --timeout): a time-out does
                                                 not stop it, and its question ends the wait and is printed. Without
                                                 --wait, its end wakes you, or starts a turn when yours has ended.
                                                 Limits: the workspace's children at once and depth
  yard crew status [<child>]                     this chat's children: state and last reply
  yard crew cancel <child>                       stop one of them
  yard agent list                                the workspace's agents: CLI, tags, tasks they get first, computer
  yard agent call <agent> --task <file>|- [--computer <name>|any] [--wait [--timeout <seconds>]] [--key <key>]
                                                 from an agent's turn: that agent does the task in a child chat of this
                                                 one, under its name. An agent that needs a computer (Windows, a GPU)
                                                 runs its commands there with yard remote run; when none is online the
                                                 call says so. --computer any keeps it on this workspace's computer.
                                                 Status and cancel are yard crew's; --wait as there
  yard project note <project> --title "<title>" (--file <path> | -)
                                                 a Markdown note on another project's canvas, for material it should
                                                 keep (findings, a hand-over). Prints its file there
  yard worktree list [--project <name>]          checkouts of a project
  yard worktree add <repo> [--base <branch>] [--readonly] [--project <name>]
                                                 check a repository out in a project (or make a read-only one writable);
                                                 with --base, a new checkout starts from that branch and its pull
                                                 request goes into it
  yard worktree fetch [<repo>] [--project <name>]
                                                 refresh origin/* in a project's checkouts (Yard fetches for you)
  yard git push [--project <name>]               push a project's branches with your GitHub, from your own terminal
                                                 (the shell's own token can only read; an agent's turn cannot push)

  yard app list                                  apps of this project: state, URLs, "not on this branch", device links
  yard app links <repo>/<app> [--qr]             an app's device links (a development build's deep link); --qr draws each as a QR code
  yard app start|stop|restart [<repo>/<app>|--all]
  yard app reset [<repo>/<app>|--all] [--keep-data]
  yard app logs <repo>/<app> [--tail 200] [--follow]
  yard app db tables <repo>/<app>
  yard app db rows <repo>/<app> <table> [--limit 50] [--offset 0]
  yard app db query <repo>/<app> "<select …>"    read only; writes are refused
  yard app config show [<repo>]                  the resolved config, with the layer each app comes from (in the workspace box: the workspace's apps)
  yard app env <repo>/<app>                      every variable the app runs with: its value (secrets masked), where it comes
                                                 from, and what needs a value or links to an app that is not there
  yard app config set <repo> <file.json>         write a project-layer app ({ "name", "spec" } or { "apps": [...] }); people promote it
  yard app ticket <url>                          a short-lived header for curl / yard-shot to open a team app or a preview

  yard preview                                   ports something in this project's box listens on, each with its
                                                 private address: people who can see the project open it signed in
                                                 to Yard (a dev server on 127.0.0.1 works too; hot reload included)
  yard preview <port>                            the private address of one port, to give to people in the chat
  yard preview publish <port> [--public] [--label <name>] [--domain <domain>] [--until process|box|manual]
                                                 only when a person asks: an address of its own on this box's computer, for the
                                                 team (--public: for anyone), until the process ends; run again to change it
  yard preview unpublish <port>                  takes that address away again

  yard context                                   what this project was given as context: each thing, its files here, what pulled it in
  yard context add <path>…                       link a file of the workspace home into this project, as the thing it is (a doc,
                                                 a note, a prototype), with everything it depends on
  yard criteria                                  the spec's acceptance criteria, numbered, with what is ticked
  yard criteria tick <n> [--note "<how>"]        tick criterion n once it is verified; Yard keeps it with the worktrees' commits
  yard criteria open <n> "<reason>"              untick criterion n, with the reason it is open
  yard goal show [--goal <slug>]                 a goal's agent: the goal, its decisions counted, its projects and their columns
  yard goal iteration                            the iteration this turn is, why Yard's goal driver started it, what it waits for
  yard goal project add "<title>" --plan <file>  a draft project with that plan as its spec, last on the goal's board
  yard goal section "<heading>"                  record a section you added to goal.md from the person's message
  yard goal update --health <on-track|at-risk|off-track> --text "<text>"|-
                                                 the goal's health and a short written update
  yard goal repo <repo> [--branch <branch>]      the repository the goal builds in
  yard goal met                                  every project is done and the statement holds: the goal is met
  yard spec status                               the project's state (Draft, Working, Done) and its ticked criteria
  yard spec status done                          mark the project done once every criterion is ticked; from an agent
                                                 turn it is applied when the turn ends well
  yard spec status draft                         from an agent turn that wrote a plan for work not done yet: the project
                                                 is a draft again when the turn ends, so a person presses Start work
  yard check -- <command…>                       run a check; its exit code, time and output tail are kept with the commits

  yard tests config show <repo>                  how Yard runs a repository's tests (commands, formats, setup)
  yard tests config set <repo> <file.json>       set them for the workspace: { "setup", "commands": [{ "name", "run", "format", "timeoutMin" }] }
                                                 format: bun-test | playwright | tsc | junit (vitest run --reporter=junit)
  yard tests baseline <repo>                     take the base branch's baseline now: what already fails there
  yard tests compare <repo> [--cached] [--for "<criterion>"]
                                                 run this checkout's tests and sort failures into new / also on main / fixed;
                                                 exits non-zero on new failures or a command with no result
  yard tests base <repo> [--setup "<install>"] [-- <command…>]
                                                 run your last failing \`yard run\` in <repo> (or the last of that command)
                                                 again on the base branch, in the same directory: which of its failures
                                                 fail there too, and which are new. Kept with the run for people to see.
                                                 --setup installs dependencies first when the repo has no test config

  yard run -- <command…>                         run a slow command (tests above all) with its output kept for Yard, so the
                                                 project shows how far it is: tests done of the total, failures by name.
                                                 $YARD_TEST_PROGRESS names a file the command may write its own progress to.
                                                 The command always runs; its exit code is yard's. It outlives the shell
                                                 that started it (the end of your turn, a tool's time-out): Yard shows how
                                                 it ends, and a new turn does not stop it. Ctrl-C or a stop in the chat do.
                                                 A command killed by a signal says why on a "yard:" line: the box's
                                                 memory, its limit of processes and threads, a stop by Yard (with the
                                                 reason), or a signal from inside the box (not memory, not Yard).
  yard run --timeout <minutes> -- <command…>     stop it after that long (exit code 124)
  yard run --memory [<size>] -- <command…>       with more memory, when the workspace allows it and the computer has room:
                                                 up to <size> (8g, 6144m; default: the workspace's "check runs may use up to")

  yard edit [--file <path>]                      checked edits to many files in one call: blocks on stdin (or in <path>),
                                                 each must match before any file is written. yard edit --help: the format

  yard pg start                                  a Postgres server of this box's own (127.0.0.1 only); prints its DATABASE_URL
  yard pg url                                    the DATABASE_URL of the running server
  yard pg reset                                  empty the database (drop and create it again)
  yard pg stop                                   stop the server; it stops with the box too
  yard redis start                               a Redis server of this box's own (127.0.0.1 only); prints its REDIS_URL
  yard redis url                                 the REDIS_URL of the running server
  yard redis reset                               empty it (FLUSHALL)
  yard redis stop                                stop the server (its data is kept); it stops with the box too
  yard android setup                             download the Android SDK (JDK, emulator, an Android 14 system image) into
                                                 ~/.cache/yard/android, once per workspace; again: nothing to do
  yard android start                             start an Android emulator on the virtual display and wait for it to boot;
                                                 needs /dev/kvm ("Android emulator (KVM)" in the Computer settings)
  yard android shot -o <file.png>                a picture of the emulator's screen
  yard android install-expo-go [--sdk <n>]       install the Expo Go that matches ./package.json's expo, then
                                                 npx expo start --android opens the app in it
  yard android stop                              stop the emulator; it stops with the box too

  yard needs set desktop [--os windows|macos|linux] [--real-screen] [--gpu] [--kvm] --why "<text>"
                                                 this project needs a machine this box is not (another OS, a real
                                                 screen, a GPU, KVM): saved, and a card in the chat lets a person pick
                                                 one of the organization's computers to run its checks on
  yard needs show                                the need, whether this box meets it, and the computer picked
  yard remote runners                            the organization's computers for the need: confirmed, reported,
                                                 not accepting runs, or what they lack
  yard computers                                 the same (yard remote computers too)
  yard remote run [--timeout <minutes>] -- <command…>
                                                 run a command on the picked computer, against this project's worktrees
                                                 as they are now (uncommitted changes too), each under its repo's name.
                                                 Files it writes to $YARD_OUT come back to .yard/remote/<run>/, PNGs also
                                                 to .yard/screenshots/. Streams the log; its exit code is yard's.
                                                 Default time limit 30 minutes, at most 120. Its computer's owner
                                                 is asked first (Run once, Always for this project, Always on this
                                                 computer, Deny); unanswered in 30 minutes, it is cancelled.
  yard remote status [<run>]                     a run (the latest without one): state, exit code, log
  yard remote cancel <run>                       stop a run

  yard feedback ["<title>"] --details "<text>" [--area environment]
                                                 tell the admins of this Yard server what this environment lacks (when
                                                 the organization lets agents do so); the computer's details go with
                                                 it. On useyard.app, or when the admins send feedback on, the Yard team
                                                 gets it too
  yard feedback connect                          this workspace's feedback form, for connecting an app to its
                                                 Feedback inbox: published or not, the address the app's server
                                                 posts to ($YARD_FEEDBACK_URL), and the fields it takes

  yard mod list                                  the mods on here, their kinds and the actions you may call
  yard mod reload                                read this project's .yard/mods again now (after changing them)
  yard mod show <mod>                            a mod's files and problems
  yard mod run <action> [--param k=v]…           run a mod's action; one that writes waits for a person
  yard mod draft <mod> [<dir>] --summary "<text>"
                                                 propose a mod's folder as a draft; a person approves it
  yard mod add <owner/repo> [--ref <ref>] [--mod <path>]… [--for me|workspace|org]
                                                 install a repo's mods (all, or those named) and what they
                                                 need; .yard/mods.lock follows
  yard mod update <mod>                          a GitHub mod's newer version, as a draft a person approves
  yard mod remove <mod>                          remove a mod installed from GitHub
  yard mod check <mod> [<dir>]                   the checks publishing runs, on a mod's folder
  yard mod publish <mod> [--repo owner/name] [--path <folder>] [--version x.y.z] [--changelog "…"] [--yes]
                                                 shows the version, changelog and checks; with --yes commits,
                                                 tags <id>-v<version> and makes a release

  yard action list                               the actions you may call as tools here, with their parameters (in
                                                 the workspace's box also every action, in ~/actions/<slug>/)
  yard action show <name>                        an action's parameters and steps
  yard action run <name> [--param k=v]… [--file k=<path>]… [--version <acv_…>] [--no-wait]
                                                 run it on the workspace's computer (files are copied from here into
                                                 the run); waits until it ends or waits for a person, then prints
                                                 its files or the failing step's log. Approvals wait for a person
  yard action status <acr_…>                     a run's steps, files and, when it failed, the end of its log
  yard action create "<title>" [--from <dir>] [--kind workflow] [--describe "<text>"]
                                                 (workspace's chats) a draft action from a folder with action.yaml
                                                 and its scripts; a person saves it
  yard action edit <name> [<dir>]                copy its files to <dir> (default ./<name>) to change them
  yard action propose <name> [<dir>] --summary "<what changed>" [--from-run <acr_…>]
                                                 the folder as a proposed version on a branch; try it with
                                                 yard action run <name> --version <acv_…>; a person applies it
  yard action secret <NAME> [--action <name>]    name a secret a step needs; a person gives the value (never you)
  yard action tool <name> <install.sh> [--version <v>] [--source "<where from>"]
                                                 add a program to the workspace's toolbox: the script installs it
                                                 into $TOOLBOX ($TOOLBOX/bin is on every step's PATH)
  yard flow list                                 the workspace's flows (multi-step HTTP checks) and their health
  yard flow show <flw_…>                         a flow's steps and its last run, step by step
  yard flow create <file.json>                   { "name", "steps": [{ "name", "method", "url", "headers", "body",
                                                 "assertions": [{ "type": "status_code", "expected": 200 }], "captures" }],
                                                 "schedule": "5m", "active": true, "environmentId": "<name or id>" }
                                                 URLs and values may use {{env.HOST}}, {{steps.0.body.id}}, {{captures.x}}
                                                 --draft: made as a draft with its block in the workspace's own
                                                 document, connected to its repositories; a person
                                                 turns it on. In a project it is always a draft of the project, merged
                                                 into the workspace by a person. --source <repo>:<path> (repeatable):
                                                 a file it was written from; give one for every such file
  yard flow update <flw_…> <file.json>           change any of those fields (the file holds only what changes); new
                                                 steps confirm its linked files, --source <repo>:<path> links more
  yard flow run <flw_…> [--env <name>]           run it now on the workspace's computer; prints each step and why a
                                                 failing one failed; exits 1 unless it passed
  yard flow runs <flw_…>                         its recent runs
  yard cron list                                 cron monitors: status, schedule, last ping
  yard cron show <cmon_…>                        one, with its ping URL and recent executions
  yard cron create <file.json>                   { "name", "schedule": "0 3 * * *", "graceSeconds": 300, "maxRuntimeSeconds": 600 }
                                                 takes --draft and --source like yard flow create
  yard env list                                  monitor environments and their variables (secret values never shown)
  yard env set <environment> <NAME> [<value>|-] [--secret] [--create]
                                                 set a variable (- reads the value from stdin); --create makes the environment
                                                 (with --draft and --source like yard flow create). Without a
                                                 value the variable is only named, for a person to fill in; a secret
                                                 of a draft is always only named: never write a secret's value
  yard insight list                              the connected databases and the stats of the workspace (not in a project)
  yard insight tables [--source <name>] [--refresh]
                                                 a connected database's tables and columns (names and types, never a
                                                 value); read from the database when they never were, or with --refresh
  yard insight add "<question>" [--source <name>] [--viz stat|table|line|bar]
                                                 put a stat in the workspace: its own agent writes the query, and a
                                                 person approves it before it runs
  yard insight ask --sql "<query>"|- --title "<title>" [--viz stat|table|line|bar] [--value <col>] [--x <col>] [--y <col>[,<col>…]]
                                                 in a stat's own chat: hand in the query for its question (- reads it
                                                 from stdin). It is a proposal: it does not run until a person approves it
  yard incident list                             incidents of the workspace's status pages
  yard incident show <inc_…>                     one, with its updates and postmortem
  yard incident update <inc_…> <investigating|identified|monitoring|resolved> "<text>"
                                                 post an update (published incidents email subscribers)
  yard incident postmortem <inc_…> [--brief]     draft a postmortem (or a brief) from the incident's evidence with
                                                 your agent; claims without evidence are dropped. A person reviews and
                                                 applies it in Monitors → Incidents; it is never published by this

In a project's box the project is always that one. Options: --json.`;

const args = process.argv.slice(2);
// After `--` everything is the command of `yard check`, never yard's own.
const dashes = args.indexOf("--");
const own = dashes > -1 ? args.slice(0, dashes) : args;
const json = own.includes("--json");
const flag = (name: string) => {
	const i = own.indexOf(name);
	return i > -1 ? own[i + 1] : undefined;
};
const VALUED = new Set(["--os", "--why", "--parent", "--batch", "--param", "--from", "--from-run", "--summary", "--version", "--describe", "--kind", "--action", "--plan", "--doc", "--after", "--env", "--project", "--tail", "--limit", "--offset", "--note", "--for", "--details", "--area", "--title", "--instructions", "--repo", "--base", "--attach", "--file", "--sql", "--viz", "--value", "--x", "--y", "--source", "--goal", "--health", "--text", "--branch", "--tag", "--setup", "-o", "--sdk", "--agent", "--role", "--key", "--timeout", "--label", "--domain", "--until", "--before", "--thread", "--ref", "--mod", "--path", "--changelog", "--task", "--computer", "--rule", "--body", "--layer", "--category", "--scope", "--depth", "--item", "--dir", "--entry", "--viewer", "--refresh-days", "--to"]);

/** Every value of a flag that may be given more than once (`--repo a --repo b`). */
const flags = (name: string) => own.flatMap((a, i) => (a === name && own[i + 1] !== undefined ? [own[i + 1]] : []));
const positional = own.filter((a, i) => !a.startsWith("--") && !VALUED.has(own[i - 1]));

function fail(message: string, code = 1): never {
	if (json) console.log(JSON.stringify({ ok: false, error: message }));
	else console.error(`yard: ${message}`);
	process.exit(code);
}

const session = process.env.YARD_BOX_SESSION;
const runDir = process.env.YARD_RUN_DIR;

/** `8g`, `8 GB`, `6144m`, `8` (gigabytes) → megabytes; null for anything else. */
function parseSize(text: string): number | null {
	const m = text.trim().match(/^(\d+(?:\.\d+)?)\s*(g|gb|gib|m|mb|mib)?$/i);
	if (!m) return null;
	const n = Number(m[1]);
	return Math.round(/^m/i.test(m[2] ?? "g") ? n : n * 1024);
}

/**
 * What an agent CLI sets so tools know an agent runs them. bun, Jest and Vitest then print only failures, which
 * leaves nothing to count while the run goes: a command under `yard run` gets none of them.
 */
const AGENT_MARKERS = ["CLAUDECODE", "CLAUDE_CODE", "AI_AGENT", "AGENT", "REPL_ID", "GEMINI_CLI", "CODEX_SANDBOX", "CODEX_THREAD_ID", "CODEX_CI", "OPENCODE", "PI_CODING_AGENT", "AUGMENT_AGENT", "GOOSE_PROVIDER", "CURSOR_AGENT", "CURSOR_TRACE_ID"];
/** Past this much output nothing more is kept for Yard to read (the command still gets all of it on its own stdout). */
const RUN_LOG_MAX = 64 * 1024 * 1024;

/**
 * The heartbeat Yard reads to know a run still goes: written whole (a new file renamed over the old one), so it is never
 * read empty, and never fatal: once Yard removed the directory there is nobody left to tell.
 */
function beatAlive(dir: string): void {
	try {
		writeFileSync(join(dir, "alive.tmp"), String(Date.now()));
		renameSync(join(dir, "alive.tmp"), join(dir, "alive"));
	} catch {
		// Gone, or not writable: the command goes on all the same.
	}
}

/**
 * `yard run [--memory [<size>]] [--timeout <minutes>] -- <command…>`: runs the command and keeps its output where
 * Yard reads it, so a test run shows how far it is (`docs/public/test-progress.md`). The command also gets
 * `$YARD_TEST_PROGRESS`, a file it may write its own progress to. With `--memory` Yard is first asked to raise this
 * box's memory limit, and it is given back after. One argument after `--` is a shell command line.
 *
 * What Yard reads is under `$YARD_RUN_DIR/runs/<id>/`: `meta.json` (the command, its directory, the process that
 * runs it), `output.log` (stdout and stderr as they came), `progress.jsonl`, `alive` (a time, every few seconds) and,
 * at the end, `end.json` (the exit code, the signal, whether the timeout ended it, and what ended it when a signal
 * did: memory, the box's task limit, Yard, or a signal from inside the box).
 *
 * With its output kept, the command does not run under this process: a supervisor (`yard run --supervise <dir>`),
 * started outside this process's tree and session, runs it and writes its end, and this process only follows the
 * output and exits with the command's code. An agent CLI that ends its shells (at the end of a turn, at its own
 * time-out) ends this process, never the check: it goes on, and Yard shows how it ends. Ctrl-C (SIGINT) stops the
 * check; Yard stops it from the chat; `--timeout` stops it by itself. In a terminal (a TTY) it runs as before, in
 * the foreground, without its output kept.
 */
// Local files only: no session, no request to Yard.
if (args[0] === "edit") process.exit(await (await import("./yard-edit.ts")).main(args.slice(1)));

if (args[0] === "run") {
	const dash = args.indexOf("--");
	const own = dash === -1 ? args.slice(1) : args.slice(1, dash);
	const command = dash === -1 ? [] : args.slice(dash + 1);
	const usage = "usage: yard run [--memory [<size>]] [--timeout <minutes>] -- <command…>";
	if (!command.length) fail(usage);
	const wantsMemory = own.includes("--memory");
	const sizeArg = own[own.indexOf("--memory") + 1];
	const size = wantsMemory && sizeArg && !sizeArg.startsWith("--") ? parseSize(sizeArg) : undefined;
	if (size === null) fail(`yard run: ${sizeArg} is not a size (8g, 6144m)`);
	const timeoutArg = own.includes("--timeout") ? own[own.indexOf("--timeout") + 1] : undefined;
	const timeoutMin = timeoutArg === undefined ? null : Number(timeoutArg);
	if (timeoutMin !== null && !(timeoutMin > 0)) fail(`yard run: --timeout takes minutes (30), not ${timeoutArg ?? "nothing"}`);
	/** Set in the supervisor: the run's directory, made by the `yard run` that started it. */
	const superviseDir = own.includes("--supervise") ? own[own.indexOf("--supervise") + 1] : undefined;
	if (own.includes("--supervise") && (!superviseDir || !runDir || resolve(superviseDir) !== join(runDir, "runs", basename(superviseDir)))) fail("yard run: --supervise is for yard itself");
	let raised = own.includes("--lower-memory");
	if (wantsMemory && !superviseDir) {
		if (!session || !runDir) console.error("yard: this shell has no Yard session, so the memory limit stays as it is.");
		else {
			const answer = await ask({ op: "box.memory.raise", ...(size ? { memoryMb: size } : {}) }, 30_000, true);
			if (!answer.ok) console.error(`yard: ${String(answer.error ?? answer.code).replace(/\.$/, "")}. Running at the normal limit.`);
			else {
				raised = !!answer.data?.applied;
				console.error(`yard: ${answer.data?.message ?? (raised ? "memory raised" : "memory not raised")}`);
			}
		}
	}
	const lower = async () => {
		if (!raised) return;
		const back = await ask({ op: "box.memory.lower" }, 30_000, true);
		if (!back?.ok) console.error("yard: could not give the memory back now; Yard does after an hour at the latest.");
	};
	// The output is kept for Yard unless a person watches it in a terminal, where the tool's own display stays as it is.
	if (runDir && !superviseDir && !process.stdout.isTTY) {
		const id = `${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`;
		const dir = join(runDir, "runs", id);
		try {
			mkdirSync(dir, { recursive: true, mode: 0o700 });
		} catch (err) {
			console.error(`yard: the output is not kept for Yard (${err.message ?? err}); the command runs all the same.`);
		}
		if (existsSync(dir)) await follow(dir, [...(timeoutArg ? ["--timeout", timeoutArg] : []), ...(raised ? ["--lower-memory"] : []), "--follower", String(process.pid)], command);
	}
	const argv = command.length === 1 ? ["bash", "-c", command[0]] : command;
	let kept: { dir: string; log: number; written: number } | null = null;
	/** Written once the command runs and stops reach it: the pid in it is what Yard and the follower signal. */
	let publishMeta = () => {};
	if (superviseDir) {
		try {
			const dir = superviseDir;
			mkdirSync(dir, { recursive: true, mode: 0o700 });
			const top = Bun.spawnSync(["git", "rev-parse", "--show-toplevel", "--show-prefix"], { stdout: "pipe", stderr: "ignore" });
			const [root, prefix] = top.exitCode === 0 ? top.stdout.toString().split("\n") : [];
			const repo = root ? basename(root.trim()) : null;
			// Where in the checkout it runs (`apps/runner/`), so `yard tests base` runs it there on the base branch.
			const inRepo = repo && prefix?.trim() ? prefix.trim() : null;
			const meta = { id: basename(dir), pid: process.pid, command: command.join(" "), cwd: process.cwd(), repo, dir: inRepo, turn: process.env.YARD_TURN ?? null, startedAt: new Date().toISOString() };
			beatAlive(dir);
			if (!existsSync(join(dir, "output.log"))) writeFileSync(join(dir, "output.log"), "");
			publishMeta = () => {
				try {
					writeFileSync(join(dir, ".meta.tmp"), JSON.stringify(meta));
					renameSync(join(dir, ".meta.tmp"), join(dir, "meta.json"));
				} catch {
					// Gone: Yard does not follow this run, and the follower ends it by its heartbeat.
				}
			};
			kept = { dir, log: openSync(join(dir, "output.log"), "a"), written: 0 };
		} catch {
			process.exit(1);
		}
	}
	const env = { ...process.env };
	if (kept) {
		for (const name of AGENT_MARKERS) delete env[name];
		env.YARD_TEST_PROGRESS = join(kept.dir, "progress.jsonl");
	}
	/** The command's output goes on to this process's own, and into the log as it came. */
	const keep = (out: NodeJS.WriteStream) => (chunk: Buffer) => {
		if (!kept) out.write(chunk);
		if (!kept || kept.written >= RUN_LOG_MAX) return;
		try {
			kept.written += writeSync(kept.log, chunk);
			if (kept.written >= RUN_LOG_MAX) writeSync(kept.log, `\nyard: the output past ${RUN_LOG_MAX / 1024 / 1024} MB is not kept; the command goes on.\n`);
		} catch {
			kept.written = RUN_LOG_MAX;
		}
	};
	const before = kept ? cgroupCounts() : null;
	const startedAt = Math.floor(Date.now() / 1000);
	// With its output kept the command leads a process group of its own, so a stop or the timeout reaches everything
	// it started (a shell does not pass a signal on to the test runner it waits for).
	const child = spawn(argv[0], argv.slice(1), { stdio: [kept ? "ignore" : "inherit", kept ? "pipe" : "inherit", kept ? "pipe" : "inherit"], env, detached: !!kept });
	const started = await new Promise<Error | null>((done) => {
		child.once("spawn", () => done(null));
		child.once("error", (err) => done(err));
	});
	if (started) {
		console.error(`yard: ${argv[0]}: ${started.message ?? started}`);
		if (kept) {
			try {
				writeSync(kept.log, `yard: ${argv[0]}: ${started.message ?? started}\n`);
			} catch {
				// The end below says it all the same.
			}
			writeFileSync(join(kept.dir, "end.json"), JSON.stringify({ exitCode: 127, signal: null, timedOut: false, endedAt: new Date().toISOString() }));
		}
		await lower();
		process.exit(127);
	}
	child.stdout?.on("data", keep(process.stdout));
	child.stderr?.on("data", keep(process.stderr));
	const kill = (signal: NodeJS.Signals) => {
		try {
			if (kept) process.kill(-child.pid, signal);
			else child.kill(signal);
		} catch {
			// Gone already.
		}
	};
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => kill(signal));
	publishMeta();
	let timedOut = false;
	const timer =
		timeoutMin === null
			? null
			: setTimeout(() => {
					timedOut = true;
					const line = `yard: stopped after ${timeoutMin} min (--timeout).\n`;
					if (kept) keep(process.stderr)(Buffer.from(line));
					else process.stderr.write(line);
					kill("SIGTERM");
					setTimeout(() => kill("SIGKILL"), 10_000).unref?.();
				}, timeoutMin * 60_000);
	const beat = kept ? setInterval(() => beatAlive(kept.dir), 5_000) : null;
	const closed = new Promise((done) => child.once("close", done));
	const [code, signalCode] = await new Promise<[number | null, NodeJS.Signals | null]>((done) => child.once("exit", (c, sig) => done([c, sig])));
	// What it wrote last is still on its way; something it left running may hold the pipes open, and is not waited for.
	if (kept) await Promise.race([closed, Bun.sleep(2_000)]);
	if (timer) clearTimeout(timer);
	if (beat) clearInterval(beat);
	// Given back before the end is written: whoever follows the run sees the limit as it was once it ends.
	await lower();
	if (kept) {
		const exitCode = signalCode ? null : code;
		const ended = timedOut ? null : killCause(before, exitCode, signalCode, startedAt, child.pid ?? 0);
		try {
			if (ended?.line) writeSync(kept.log, `${ended.line}\n`);
			closeSync(kept.log);
			const end = JSON.stringify({ exitCode, signal: signalCode ?? null, timedOut, endedAt: new Date().toISOString(), ...(ended ? { oom: ended.oom, cause: ended.cause } : {}) });
			// For the `yard run` that follows it, apart from the run's directory, which Yard removes once it read the end.
			const follower = own.includes("--follower") ? Number(own[own.indexOf("--follower") + 1]) : 0;
			if (follower > 1 && alive(follower)) {
				writeFileSync(join(runDir!, "runs-ended", `.${basename(kept.dir)}.tmp`), end);
				renameSync(join(runDir!, "runs-ended", `.${basename(kept.dir)}.tmp`), join(runDir!, "runs-ended", `${basename(kept.dir)}.json`));
			}
			writeFileSync(join(kept.dir, ".end.tmp"), end);
			renameSync(join(kept.dir, ".end.tmp"), join(kept.dir, "end.json"));
		} catch {
			// Yard then sees the run end when `alive` goes stale.
		}
	}
	process.exit(timedOut ? 124 : signalCode ? 128 + ({ SIGHUP: 1, SIGINT: 2, SIGKILL: 9, SIGTERM: 15 }[signalCode] ?? 0) : (code ?? 1));
}

/**
 * The `yard run` an agent or a script called, when the output is kept: starts the supervisor that runs the command
 * (outside this process's tree and session), shows its output as it comes, and exits as the command did. Ended by
 * SIGTERM or SIGHUP (the caller's shell going away), it leaves the check running; SIGINT stops the check.
 */
async function follow(dir: string, flags: string[], command: string[]): Promise<void> {
	const script = process.argv[1] ?? "/opt/yard/yard.ts";
	const endedFile = join(dirname(dirname(dir)), "runs-ended", `${basename(dir)}.json`);
	let log: number;
	try {
		mkdirSync(dir, { recursive: true, mode: 0o700 });
		writeFileSync(join(dir, "output.log"), "");
		// Opened before the command starts: Yard removes a run's directory once it read its end, and a command that
		// ends at once may be gone before this process looks. The open file still reads.
		log = openSync(join(dir, "output.log"), "r");
		mkdirSync(dirname(endedFile), { recursive: true, mode: 0o700 });
	} catch (err) {
		// The command then runs here, in the foreground, as in a terminal.
		console.error(`yard: the output is not kept for Yard (${(err as Error).message ?? err}); the command runs all the same.`);
		return;
	}
	// `sh` starts the supervisor in the background and exits at once: its parent is then the box's init, so nothing
	// that ends this process's tree (by walking its children) reaches the check. `detached` gives it its own session.
	const supervise = [script, "run", "--supervise", dir, ...flags, "--", ...command];
	if (process.platform === "win32") {
		// Windows (a direct-mode runner): no sh in between. `detached` gives the supervisor a process of its own that
		// outlives this one; its windows (a game the command starts) stay visible.
		const child = spawn(process.execPath, supervise, { stdio: "ignore", detached: true, windowsHide: false });
		child.once("error", () => {});
		child.unref();
	} else {
		const launcher = spawn("sh", ["-c", 'exec 0</dev/null 1>/dev/null 2>&1; "$@" & exit 0', "sh", process.execPath, ...supervise], { stdio: "ignore", detached: true });
		await new Promise((done) => {
			launcher.once("exit", done);
			launcher.once("error", done);
		});
	}
	let pid: number | null = null;
	const metaBy = Date.now() + 15_000;
	while (pid === null) {
		try {
			const meta = JSON.parse(readFileSync(join(dir, "meta.json"), "utf8")) as { pid?: unknown };
			if (typeof meta.pid === "number") pid = meta.pid;
		} catch {
			// Not written yet.
		}
		if (pid !== null) break;
		// A command that ended at once may be over, and its directory gone, before its meta was read here.
		if (Date.now() > metaBy || existsSync(endedFile) || existsSync(join(dir, "end.json"))) break;
		await Bun.sleep(50);
	}
	let leaving = false;
	process.on("SIGINT", () => {
		try {
			if (pid) process.kill(pid, "SIGINT");
		} catch {
			// Over already.
		}
	});
	for (const signal of ["SIGTERM", "SIGHUP"] as const) {
		process.on(signal, () => {
			leaving = true;
			try {
				process.stderr.write(`yard: the check goes on in the background${pid ? ` (pid ${pid})` : ""}; Yard shows how it ends. Ctrl-C or \`kill ${pid ?? "<pid>"}\` stops it.\n`);
			} catch {
				// Nobody reads this any more.
			}
			process.exit(128 + (signal === "SIGTERM" ? 15 : 1));
		});
	}

	const buffer = Buffer.alloc(256 * 1024);
	let offset = 0;
	let echo = true;
	const drain = () => {
		for (;;) {
			let n = 0;
			try {
				n = readSync(log, buffer, 0, buffer.length, offset);
			} catch {
				return;
			}
			if (n <= 0) return;
			offset += n;
			if (!echo) continue;
			try {
				writeSync(1, buffer.subarray(0, n));
			} catch {
				// Whoever read this process's output is gone: the check is not.
				echo = false;
			}
		}
	};
	let lastBeat = Date.now();
	for (;;) {
		drain();
		let end: { exitCode?: unknown; signal?: unknown; timedOut?: unknown } | null = null;
		for (const file of [endedFile, join(dir, "end.json")]) {
			try {
				end ??= JSON.parse(readFileSync(file, "utf8"));
			} catch {
				// Not there (yet, or any more).
			}
		}
		if (end) {
			drain();
			rmSync(endedFile, { force: true });
			const signal = typeof end.signal === "string" ? end.signal : null;
			const code = typeof end.exitCode === "number" ? end.exitCode : null;
			process.exit(end.timedOut === true ? 124 : signal ? 128 + ({ SIGHUP: 1, SIGINT: 2, SIGKILL: 9, SIGTERM: 15 }[signal] ?? 0) : (code ?? 1));
		}
		// The supervisor beats every 5 s; one that never started, or died without a word, is not waited for forever.
		try {
			lastBeat = Math.max(lastBeat, Number(readFileSync(join(dir, "alive"), "utf8").trim()) || 0);
		} catch {
			// Not written yet.
		}
		if (pid === null || (Date.now() - lastBeat > 60_000 && !alive(pid))) {
			if (!leaving) console.error(pid === null ? "yard: the check did not start." : "yard: the check stopped without saying how it ended.");
			process.exit(1);
		}
		await Bun.sleep(200);
	}
}

/** Whether a process of this box still runs (signal 0). */
function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (err) {
		return (err as NodeJS.ErrnoException).code === "EPERM";
	}
}

/** The box cgroup's memory-kill and task-limit counts (`memory.events` oom_kill, `pids.events` max), when readable. */
function cgroupCounts(): { oomKills: number | null; taskLimit: number | null } {
	const dir = process.env.YARD_OOM_CGROUP || "/sys/fs/cgroup";
	const count = (file: string, key: string): number | null => {
		try {
			const m = readFileSync(join(dir, file), "utf8").match(new RegExp(`^${key} (\\d+)$`, "m"));
			return m ? Number(m[1]) : null;
		} catch {
			return null;
		}
	};
	return { oomKills: count("memory.events", "oom_kill"), taskLimit: count("pids.events", "max") };
}

/**
 * What ended a command, read as `yard-oom.sh` reads it: a memory kill (`oom_kill` rose), the box's task limit (it
 * failed and `pids.events` max rose), a kill record of Yard's (`/run/yard/kills`) for this run, its turn or the whole
 * box, or else a SIGKILL from inside the box. Null for a command that ended by itself without a signal.
 */
function killCause(before: ReturnType<typeof cgroupCounts> | null, exitCode: number | null, signal: string | null, startedAt: number, childPid: number): { oom: boolean | null; cause: string | null; line: string | null } | null {
	const signalled = !!signal || exitCode === 137 || exitCode === 143 || exitCode === 129;
	if (!signalled && (exitCode ?? 0) === 0) return null;
	const after = cgroupCounts();
	const oom = before?.oomKills != null && after.oomKills != null ? after.oomKills > before.oomKills : null;
	if (oom) return { oom, cause: "the box ran out of memory", line: null };
	if (before?.taskLimit != null && after.taskLimit != null && after.taskLimit > before.taskLimit) {
		let max = "";
		try {
			max = readFileSync(join(process.env.YARD_OOM_CGROUP || "/sys/fs/cgroup", "pids.max"), "utf8").trim();
		} catch {
			// Said without the number.
		}
		const cause = `the box reached its limit of ${/^\d+$/.test(max) ? max : "its"} processes and threads, so some could not start`;
		return { oom, cause, line: `yard: ${cause}. Run fewer test files at once.` };
	}
	if (!signalled) return null;
	const why = stoppedByYard(startedAt, childPid);
	if (why) return { oom, cause: `stopped by Yard: ${why}`, line: `yard: the check was stopped by Yard: ${why}.` };
	if (signal === "SIGKILL" || exitCode === 137) {
		const cause = "killed by a signal from inside the box (not memory, not Yard)";
		return { oom, cause, line: `yard: the check was ${cause}.` };
	}
	return { oom, cause: null, line: null };
}

/** The reason of the newest kill record of Yard's written since `startedAt` that covers this run, its turn or the box. */
function stoppedByYard(startedAt: number, childPid: number): string | null {
	const dir = process.env.YARD_KILLS || (runDir ? join(runDir, "kills") : "/run/yard/kills");
	let best: { at: number; why: string } | null = null;
	let names: string[] = [];
	try {
		names = readdirSync(dir).filter((name) => /^\d{1,13}-\d{1,10}\.json$/.test(name));
	} catch {
		return null;
	}
	for (const name of names) {
		try {
			const r = JSON.parse(readFileSync(join(dir, name), "utf8")) as { atEpoch?: unknown; why?: unknown; pids?: unknown; box?: unknown; turnId?: unknown };
			const at = typeof r.atEpoch === "number" ? r.atEpoch : -1;
			if (at + 1 < startedAt || typeof r.why !== "string" || !r.why) continue;
			const pids = Array.isArray(r.pids) ? r.pids : [];
			const mine = r.box === true || pids.includes(process.pid) || pids.includes(childPid) || (typeof r.turnId === "string" && !!r.turnId && r.turnId === process.env.YARD_TURN);
			if (mine && (!best || at >= best.at)) best = { at, why: r.why.slice(0, 300) };
		} catch {
			// Not a record.
		}
	}
	return best?.why ?? null;
}
/**
 * The environment for a server `yard pg` / `yard redis` start: this one without the turn's `YARD_TURN` / `YARD_BOX`
 * tags. The server belongs to the box, not to the turn that started it: carrying the tags, it would read as that
 * turn's background work (the chat stays "working" for as long as the database runs, `apps/runner/src/agent/background.ts`)
 * and the next turn would stop it as a leftover.
 */
const serverEnv = () => {
	const env = { ...process.env };
	delete env.YARD_TURN;
	delete env.YARD_BOX;
	return env;
};
/**
 * `yard pg`: a Postgres server for this box alone, run as the box's user (`initdb`, `pg_ctl`), with its data under
 * `~/.cache/yard/pg/<box>`. It listens on 127.0.0.1 only, on a free port, with no Unix socket, and ends with the box.
 * Needs no runner: everything happens here.
 */
if (args[0] === "pg") {
	const sub = args[1] ?? "url";
	const box = (process.env.YARD_CONTAINER || "workspace").replace(/[^A-Za-z0-9_-]/g, "-");
	const dir = join(process.env.YARD_PG_DIR || join(homedir(), ".cache", "yard", "pg"), box);
	const data = join(dir, "data");
	const portFile = join(dir, "port");
	const DB = "yard";
	const USER = "yard";
	/** The newest installed server (`/usr/lib/postgresql/<n>/bin`), or `$YARD_PG_BIN`. */
	const bin = (() => {
		if (process.env.YARD_PG_BIN) return process.env.YARD_PG_BIN;
		const root = "/usr/lib/postgresql";
		const versions = existsSync(root) ? readdirSync(root).filter((v) => /^\d+$/.test(v)).sort((a, b) => Number(b) - Number(a)) : [];
		if (!versions.length) fail("Postgres is not installed in this box image (no /usr/lib/postgresql/<version>/bin).");
		return join(root, versions[0], "bin");
	})();
	const run = (tool: string, argv: string[]) => {
		const r = Bun.spawnSync([join(bin, tool), ...argv], { stdout: "pipe", stderr: "pipe", env: serverEnv() });
		return { ok: r.exitCode === 0, out: `${r.stdout.toString()}${r.stderr.toString()}`.trim() };
	};
	const port = () => (existsSync(portFile) ? Number(readFileSync(portFile, "utf8").trim()) : null);
	const url = (db = DB) => `postgres://${USER}@127.0.0.1:${port()}/${db}`;
	/** Running, by the server's pid file; a pid left from before the box restarted (another process now, or none) is removed. */
	const running = () => {
		const pidFile = join(data, "postmaster.pid");
		if (!existsSync(pidFile)) return false;
		const pid = Number(readFileSync(pidFile, "utf8").split("\n")[0]);
		let comm = "";
		try {
			comm = readFileSync(`/proc/${pid}/comm`, "utf8").trim();
		} catch {}
		if (comm === "postgres") return true;
		rmSync(pidFile, { force: true });
		return false;
	};
	/** A port nothing listens on now: the kernel picks one. */
	const freePort = () => {
		const server = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
		const p = server.port;
		server.stop(true);
		return p;
	};
	const sql = async (db: string, statements: string[]) => {
		const client = new Bun.SQL(url(db));
		try {
			for (const statement of statements) await client.unsafe(statement);
		} finally {
			await client.close();
		}
	};
	const say = (text: string, data?: Record<string, unknown>) => {
		if (json) console.log(JSON.stringify({ ok: true, data: { ...(data ?? {}), url: port() ? url() : null } }));
		else console.log(text);
		process.exit(0);
	};
	const start = async () => {
		if (running()) return false;
		mkdirSync(dir, { recursive: true, mode: 0o700 });
		if (!existsSync(join(data, "PG_VERSION"))) {
			const init = run("initdb", ["-D", data, "-U", USER, "--auth=trust", "-E", "UTF8", "--locale=C.UTF-8"]);
			if (!init.ok) fail(`initdb failed:\n${init.out}`);
		}
		writeFileSync(portFile, String(freePort()));
		const options = `-c listen_addresses=127.0.0.1 -p ${port()} -c unix_socket_directories=''`;
		const started = run("pg_ctl", ["-D", data, "-l", join(dir, "server.log"), "-o", options, "-w", "-t", "60", "start"]);
		if (!started.ok) fail(`the server did not start:\n${started.out}\n(log: ${join(dir, "server.log")})`);
		const client = new Bun.SQL(url("postgres"));
		const [exists] = await client`select 1 from pg_database where datname = ${DB}`;
		if (!exists) await client.unsafe(`create database ${DB}`);
		await client.close();
		return true;
	};
	if (sub === "start") {
		const fresh = await start();
		say(`${fresh ? "Postgres is running" : "Postgres was already running"} (data in ${dir}).\nDATABASE_URL=${url()}`);
	}
	if (sub === "url") {
		if (!running()) fail("Postgres is not running in this box: yard pg start");
		if (json) say("");
		console.log(url());
		process.exit(0);
	}
	if (sub === "reset") {
		await start();
		await sql("postgres", [`drop database if exists ${DB} with (force)`, `create database ${DB}`]);
		say(`The ${DB} database is empty again.\nDATABASE_URL=${url()}`);
	}
	if (sub === "stop") {
		if (!running()) say("Postgres is not running.");
		const stopped = run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]);
		if (!stopped.ok) fail(`could not stop the server:\n${stopped.out}`);
		say("Postgres stopped. Its data is kept; yard pg start starts it again.");
	}
	fail("usage: yard pg start | stop | reset | url");
}
/**
 * `yard redis`: a Redis server for this box alone, run as the box's user, with its data under `~/.cache/yard/redis/<box>`.
 * It listens on 127.0.0.1 only, on a free port, with no Unix socket and protected mode on, and ends with the box.
 * Needs no runner: everything happens here. `$YARD_REDIS_BIN` / `$YARD_REDIS_CLI` name other binaries than the box's.
 */
/**
 * `yard android`: an Android emulator in this box, for looking at a React Native / Expo app's screens. The SDK is
 * never in the image: `setup` downloads a JDK, Google's command-line tools, the emulator and one system image into
 * `~/.cache/yard/android` once per workspace (every box of the workspace shares the home). Each box runs its own
 * emulator (its own AVD, `yard-<box>`) on the virtual display. It needs `/dev/kvm`, which a box gets only when the
 * workspace has "Android emulator (KVM)" on, on a runner whose machine has it: without it, `start` refuses at once.
 */
if (args[0] === "android") {
	const sub = args[1] ?? "";
	const box = (process.env.YARD_CONTAINER || "workspace").replace(/[^A-Za-z0-9_-]/g, "-");
	const dir = process.env.YARD_ANDROID_DIR || join(homedir(), ".cache", "yard", "android");
	// Pinned, so every box of a workspace (and every workspace) runs the same emulator.
	const CMDLINE_TOOLS = "11076708";
	const API = "34";
	const IMAGE = `system-images;android-${API};google_apis;x86_64`;
	const PACKAGES = ["platform-tools", "emulator", IMAGE];
	const READY = `${CMDLINE_TOOLS} ${PACKAGES.join(" ")}`;
	const MIN_MEMORY_MB = 4096;
	const sdk = join(dir, "sdk");
	const jdk = join(dir, "jdk");
	const readyFile = join(dir, ".ready");
	const state = join(dir, "boxes", box);
	const avd = `yard-${box}`;
	const kvmDevice = process.env.YARD_KVM_DEVICE || "/dev/kvm";
	const env = () => ({
		...serverEnv(),
		JAVA_HOME: jdk,
		ANDROID_HOME: sdk,
		ANDROID_SDK_ROOT: sdk,
		// avdmanager writes AVDs under the user home (`user/avd`); the emulator looks in ANDROID_AVD_HOME: the same folder.
		ANDROID_USER_HOME: join(dir, "user"),
		ANDROID_AVD_HOME: join(dir, "user", "avd"),
		PATH: [join(jdk, "bin"), join(sdk, "cmdline-tools", "latest", "bin"), join(sdk, "platform-tools"), join(sdk, "emulator"), process.env.PATH].join(":"),
	});
	const run = (argv: string[], options: { stdin?: string; timeoutMs?: number } = {}) => {
		try {
			const r = Bun.spawnSync(argv, { stdout: "pipe", stderr: "pipe", env: env(), stdin: options.stdin === undefined ? "ignore" : Buffer.from(options.stdin), timeout: options.timeoutMs });
			return { ok: r.exitCode === 0, out: r.stdout, text: `${r.stdout.toString()}${r.stderr.toString()}`.trim() };
		} catch (err) {
			return { ok: false, out: Buffer.alloc(0), text: String(err) };
		}
	};
	const must = (what: string, argv: string[], options?: { stdin?: string; timeoutMs?: number }) => {
		const r = run(argv, options);
		if (!r.ok) fail(`${what} failed:\n${r.text.split("\n").slice(-15).join("\n")}`);
		return r;
	};
	const ready = () => existsSync(readyFile) && readFileSync(readyFile, "utf8").trim() === READY;
	const paths = `ANDROID_HOME=${sdk}\nPATH=${join(sdk, "platform-tools")}:${join(sdk, "emulator")}:$PATH`;
	const serialFile = join(state, "serial");
	const pidFile = join(state, "emulator.pid");
	const serial = () => (existsSync(serialFile) ? readFileSync(serialFile, "utf8").trim() : null);
	const alive = () => {
		if (!existsSync(pidFile)) return false;
		try {
			return readFileSync(`/proc/${Number(readFileSync(pidFile, "utf8"))}/cmdline`, "utf8").includes("emulator");
		} catch {
			return false;
		}
	};
	const adb = (...argv: string[]) => run([join(sdk, "platform-tools", "adb"), ...(serial() ? ["-s", serial()!] : []), ...argv], { timeoutMs: 120_000 });
	const say = (text: string, data?: Record<string, unknown>) => {
		if (json) console.log(JSON.stringify({ ok: true, data: { ...(data ?? {}), androidHome: sdk, serial: alive() ? serial() : null } }));
		else console.log(text);
		process.exit(0);
	};

	if (sub === "setup") {
		if (ready()) say(`The Android SDK is already set up (${READY}); nothing was downloaded.\n${paths}`, { downloaded: false });
		mkdirSync(dir, { recursive: true });
		// Two boxes of the workspace setting up at once would download into the same folders.
		const lock = join(dir, ".setup.lock");
		try {
			mkdirSync(lock);
		} catch {
			fail(`another box of this workspace is setting the Android SDK up (${lock}); wait for it, or remove that folder if nothing is running.`);
		}
		try {
			const tmp = join(dir, "download");
			rmSync(tmp, { recursive: true, force: true });
			mkdirSync(tmp, { recursive: true });
			if (!existsSync(join(jdk, "bin", "java"))) {
				console.error("Downloading a JDK 17 (Temurin)…");
				must("downloading the JDK", ["curl", "-fsSL", "-o", join(tmp, "jdk.tar.gz"), "https://api.adoptium.net/v3/binary/latest/17/ga/linux/x64/jdk/hotspot/normal/eclipse"], { timeoutMs: 900_000 });
				rmSync(jdk, { recursive: true, force: true });
				mkdirSync(jdk, { recursive: true });
				must("unpacking the JDK", ["tar", "-xzf", join(tmp, "jdk.tar.gz"), "-C", jdk, "--strip-components=1"]);
			}
			const tools = join(sdk, "cmdline-tools", "latest");
			if (!existsSync(join(tools, "bin", "sdkmanager"))) {
				console.error("Downloading the Android command-line tools…");
				must("downloading the command-line tools", ["curl", "-fsSL", "-o", join(tmp, "tools.zip"), `https://dl.google.com/android/repository/commandlinetools-linux-${CMDLINE_TOOLS}_latest.zip`], { timeoutMs: 900_000 });
				must("unpacking the command-line tools", ["unzip", "-q", "-o", join(tmp, "tools.zip"), "-d", tmp]);
				rmSync(tools, { recursive: true, force: true });
				mkdirSync(dirname(tools), { recursive: true });
				renameSync(join(tmp, "cmdline-tools"), tools);
			}
			const sdkmanager = join(tools, "bin", "sdkmanager");
			must("accepting the SDK licences", [sdkmanager, `--sdk_root=${sdk}`, "--licenses"], { stdin: "y\n".repeat(20), timeoutMs: 300_000 });
			console.error(`Installing ${PACKAGES.join(", ")} (a few GB, once per workspace)…`);
			must("sdkmanager", [sdkmanager, `--sdk_root=${sdk}`, ...PACKAGES], { stdin: "y\n".repeat(20), timeoutMs: 3_600_000 });
			rmSync(tmp, { recursive: true, force: true });
			writeFileSync(readyFile, `${READY}\n`);
		} finally {
			rmSync(lock, { recursive: true, force: true });
		}
		say(`The Android SDK is set up in ${sdk}. yard android start runs the emulator.\n${paths}`, { downloaded: true });
	}

	if (sub === "start") {
		// Checked first, and before anything else is touched: without the device no emulator can start here.
		try {
			closeSync(openSync(kvmDevice, "r+"));
		} catch {
			fail(`This box has no ${kvmDevice}, so no Android emulator can run in it: turn on "Android emulator (KVM)" in the workspace's Computer settings, or move the workspace to a computer that has KVM.`);
		}
		const memory = Number(process.env.YARD_MEMORY_MB || 0);
		if (memory && memory < MIN_MEMORY_MB) fail(`This box has ${memory} MB of memory; the Android emulator needs at least ${MIN_MEMORY_MB} MB. Raise the box's memory in the workspace's (or this project's) Resources settings.`);
		if (!ready()) fail("The Android SDK is not set up in this workspace yet: yard android setup");
		if (alive()) say(`The emulator is already running: ${serial()}`);
		mkdirSync(state, { recursive: true });
		if (!existsSync(join(dir, "user", "avd", `${avd}.ini`))) must("creating the emulator (avdmanager)", [join(sdk, "cmdline-tools", "latest", "bin", "avdmanager"), "create", "avd", "-n", avd, "-k", IMAGE, "-d", "pixel_6", "--force"], { stdin: "no\n" });
		const display = must("starting the virtual display", ["yard-display"]).text.split("\n").at(-1)!;
		const gpu = existsSync("/dev/nvidia0") || !!process.env.NVIDIA_VISIBLE_DEVICES;
		const log = openSync(join(state, "emulator.log"), "w");
		// The emulator belongs to the box, not to the turn that started it (see `serverEnv`).
		const child = spawn(join(sdk, "emulator", "emulator"), ["-avd", avd, "-port", "5554", "-no-audio", "-no-boot-anim", "-no-snapshot-save", "-no-metrics", "-gpu", gpu ? "host" : "swiftshader_indirect", "-memory", "2048"], { detached: true, stdio: ["ignore", log, log], env: { ...env(), DISPLAY: display } });
		child.unref();
		writeFileSync(pidFile, String(child.pid));
		writeFileSync(serialFile, "emulator-5554");
		const timeout = Number(process.env.YARD_ANDROID_BOOT_SECONDS || 300) * 1000;
		const until = Date.now() + timeout;
		while (Date.now() < until) {
			if (!alive()) fail(`the emulator stopped while starting:\n${readFileSync(join(state, "emulator.log"), "utf8").split("\n").slice(-15).join("\n")}`);
			if (adb("shell", "getprop", "sys.boot_completed").text.trim() === "1") say(`The emulator is running on ${display}: ${serial()}\nyard android shot -o <file.png> takes a picture of its screen.\n${paths}`);
			await Bun.sleep(2000);
		}
		fail(`the emulator did not finish booting in ${timeout / 1000} s (log: ${join(state, "emulator.log")})`);
	}

	if (sub === "shot") {
		const out = flag("-o") ?? positional[2];
		if (!out) fail("usage: yard android shot -o <file.png>");
		if (!alive()) fail("The emulator is not running in this box: yard android start");
		const shot = adb("exec-out", "screencap", "-p");
		if (!shot.ok || shot.out.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") fail(`the screenshot failed:\n${shot.text.slice(0, 2000)}`);
		mkdirSync(dirname(resolve(out)), { recursive: true });
		writeFileSync(out, shot.out);
		say(`Saved the emulator's screen to ${out}.`, { file: out });
	}

	if (sub === "install-expo-go") {
		if (!alive()) fail("The emulator is not running in this box: yard android start");
		// The Expo Go that matches the project's Expo SDK: `--sdk <n>`, or the `expo` dependency of ./package.json.
		let major = flag("--sdk");
		if (!major) {
			let version = "";
			try {
				const pkg = JSON.parse(readFileSync("package.json", "utf8"));
				version = pkg.dependencies?.expo ?? pkg.devDependencies?.expo ?? "";
			} catch {}
			major = version.match(/(\d+)\./)?.[1];
			if (!major) fail("No expo dependency in ./package.json: run this in the app's folder, or pass --sdk <version>.");
		}
		const versions = must("asking Expo for its versions", ["curl", "-fsSL", "https://exp.host/--/api/v2/versions"], { timeoutMs: 60_000 });
		const url = JSON.parse(versions.out.toString()).sdkVersions?.[`${major}.0.0`]?.androidClientUrl;
		if (!url) fail(`Expo lists no Expo Go for Android for SDK ${major}.`);
		const apk = join(dir, "expo-go", basename(new URL(url).pathname));
		if (!existsSync(apk)) {
			mkdirSync(dirname(apk), { recursive: true });
			must("downloading Expo Go", ["curl", "-fsSL", "-o", `${apk}.tmp`, url], { timeoutMs: 900_000 });
			renameSync(`${apk}.tmp`, apk);
		}
		const installed = adb("install", "-r", apk);
		if (!installed.ok) fail(`adb install failed:\n${installed.text}`);
		say(`Expo Go for SDK ${major} is installed. Now: npx expo start --android (the emulator reaches Metro on the box at 10.0.2.2).`);
	}

	if (sub === "stop") {
		if (!alive()) say("The emulator is not running.");
		adb("emu", "kill");
		const pid = Number(readFileSync(pidFile, "utf8"));
		for (let i = 0; i < 20 && alive(); i++) await Bun.sleep(500);
		// Started detached, so it leads a process group of its own: whatever it started goes with it.
		for (const signal of ["SIGTERM", "SIGKILL"] as const) {
			try {
				process.kill(-pid, signal);
			} catch {}
			if (signal === "SIGTERM") await Bun.sleep(500);
		}
		rmSync(pidFile, { force: true });
		say("The emulator stopped. yard android start starts it again; what was installed in it is kept.");
	}

	fail("usage: yard android setup | start | shot -o <file.png> | install-expo-go [--sdk <n>] | stop");
}
if (args[0] === "redis") {
	const sub = args[1] ?? "url";
	const box = (process.env.YARD_CONTAINER || "workspace").replace(/[^A-Za-z0-9_-]/g, "-");
	const dir = join(process.env.YARD_REDIS_DIR || join(homedir(), ".cache", "yard", "redis"), box);
	const portFile = join(dir, "port");
	const pidFile = join(dir, "redis.pid");
	const server = process.env.YARD_REDIS_BIN || "redis-server";
	const cli = process.env.YARD_REDIS_CLI || "redis-cli";
	const port = () => (existsSync(portFile) ? Number(readFileSync(portFile, "utf8").trim()) : null);
	const url = () => `redis://127.0.0.1:${port()}/0`;
	const run = (argv: string[]) => {
		try {
			const r = Bun.spawnSync(argv, { stdout: "pipe", stderr: "pipe", env: serverEnv() });
			return { ok: r.exitCode === 0, out: `${r.stdout.toString()}${r.stderr.toString()}`.trim() };
		} catch (err) {
			return { ok: false, out: String(err instanceof Error ? err.message : err) };
		}
	};
	const ask = (...command: string[]) => run([cli, "-h", "127.0.0.1", "-p", String(port()), ...command]);
	/** Running, by its pid file; a pid left from before the box restarted (another process now, or none) is removed. */
	const running = () => {
		if (!existsSync(pidFile)) return false;
		const pid = Number(readFileSync(pidFile, "utf8").trim());
		let comm = "";
		try {
			comm = readFileSync(`/proc/${pid}/comm`, "utf8").trim();
		} catch {}
		if (comm.startsWith("redis-server")) return true;
		rmSync(pidFile, { force: true });
		return false;
	};
	const freePort = () => {
		const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
		const p = listener.port;
		listener.stop(true);
		return p;
	};
	const say = (text: string) => {
		if (json) console.log(JSON.stringify({ ok: true, data: { url: port() && running() ? url() : null } }));
		else console.log(text);
		process.exit(0);
	};
	const start = async () => {
		if (running()) return false;
		if (!run([server, "--version"]).ok) fail("Redis is not installed in this box image (no redis-server). Ask for it with yard feedback --area environment.");
		mkdirSync(dir, { recursive: true, mode: 0o700 });
		writeFileSync(portFile, String(freePort()));
		const started = run([server, "--bind", "127.0.0.1", "--port", String(port()), "--protected-mode", "yes", "--dir", dir, "--dbfilename", "dump.rdb", "--save", "60 1", "--appendonly", "no", "--daemonize", "yes", "--pidfile", pidFile, "--logfile", join(dir, "server.log")]);
		if (!started.ok) fail(`the server did not start:\n${started.out}\n(log: ${join(dir, "server.log")})`);
		for (let i = 0; i < 100; i++) {
			if (ask("ping").out === "PONG") return true;
			await Bun.sleep(100);
		}
		fail(`the server did not answer (log: ${join(dir, "server.log")})`);
	};
	if (sub === "start") {
		const fresh = await start();
		say(`${fresh ? "Redis is running" : "Redis was already running"} (data in ${dir}).\nREDIS_URL=${url()}`);
	}
	if (sub === "url") {
		if (!running()) fail("Redis is not running in this box: yard redis start");
		if (json) say("");
		console.log(url());
		process.exit(0);
	}
	if (sub === "reset") {
		await start();
		const flushed = ask("flushall");
		if (!flushed.ok) fail(`could not empty it:\n${flushed.out}`);
		say(`Redis is empty again.\nREDIS_URL=${url()}`);
	}
	if (sub === "stop") {
		if (!running()) say("Redis is not running.");
		const stopped = ask("shutdown", "save");
		// The connection closes as the server goes: that is the answer, not a failure.
		for (let i = 0; i < 50 && running(); i++) await Bun.sleep(100);
		if (running()) fail(`could not stop the server:\n${stopped.out}`);
		say("Redis stopped. Its data is kept; yard redis start starts it again.");
	}
	fail("usage: yard redis start | stop | reset | url");
}
if (!session || !runDir) {
	if (positional.length === 0 || positional[0] === "help") {
		console.log(USAGE);
		process.exit(0);
	}
	fail("this yard runs inside a Yard box and works in a Yard terminal or agent turn. On your own machine, install the yard CLI (https://useyard.app/docs).", 2);
}

/**
 * What a request file carries instead of the session: its public half, a nonce, and an HMAC keyed with its signature
 * over the nonce and the digest of the request's JSON. Good for that one request only (`BoxCliProof`).
 */
function proofOf(session: string, request: Record<string, unknown>): { claims: string; nonce: string; mac: string } {
	const [claims = "", signature = ""] = session.split(".");
	const nonce = `${Date.now()}-${randomBytes(16).toString("hex")}`;
	const digest = createHash("sha256").update(JSON.stringify(request)).digest("hex");
	return { claims, nonce, mac: createHmac("sha256", signature).update(`${nonce}\n${digest}`).digest("hex") };
}

type Answer = { ok: boolean; data?: any; code?: string; error?: string };

/**
 * Leaves a request for the runner and waits for Yard's answer. A request another box's relay picked up (`wrong_box`)
 * was refused before it did anything, so it is asked once more, under a new id.
 */
async function ask(request: Record<string, unknown>, waitMs = 60_000, soft = false): Promise<Answer> {
	const first = await askOnce(request, waitMs, soft);
	return first.ok || first.code !== "wrong_box" ? first : askOnce(request, waitMs, soft);
}

/** One request, one answer. */
async function askOnce(request: Record<string, unknown>, waitMs: number, soft: boolean): Promise<Answer> {
	// A member's requests (they carry the box session) go to their own run directory, which no one else can read.
	const dir = process.env.YARD_CLI_DIR || join(runDir, "cli");
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const id = `${Date.now()}-${randomBytes(6).toString("hex")}`;
	// Written aside, then renamed: the runner never reads half a request.
	const tmp = join(dir, `.${id}.tmp`);
	// Never the session itself: any process of the workspace can read this directory (`BoxCliProof`).
	writeFileSync(tmp, JSON.stringify({ proof: proofOf(session, request), request }), { mode: 0o600 });
	renameSync(tmp, join(dir, `${id}.json`));
	const resultFile = join(dir, `${id}.result.json`);
	const until = Date.now() + waitMs;
	while (Date.now() < until) {
		if (existsSync(resultFile)) {
			try {
				const result = JSON.parse(readFileSync(resultFile, "utf8"));
				rmSync(resultFile, { force: true });
				return result;
			} catch {
				// Not all there yet.
			}
		}
		await Bun.sleep(150);
	}
	rmSync(join(dir, `${id}.json`), { force: true });
	if (soft) return { ok: false, code: "no_answer", error: "Yard did not answer" };
	fail("Yard did not answer. Is the computer connected? Try again in a moment.");
}

/** "3 min ago" for an ISO time. */
function ago(iso: string): string {
	const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
	if (!Number.isFinite(s)) return "";
	if (s < 60) return "just now";
	if (s < 3600) return `${Math.floor(s / 60)} min ago`;
	if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
	return `${Math.floor(s / 86_400)} d ago`;
}

function done(result: { ok: boolean; data?: any; code?: string; error?: string }, print: (data: any) => void): never {
	if (json) {
		console.log(JSON.stringify(result));
		process.exit(result.ok ? 0 : 1);
	}
	if (!result.ok) fail(result.error ?? result.code ?? "refused");
	print(result.data);
	process.exit(0);
}

const table = (rows: string[][]) => {
	const widths = rows[0]?.map((_, i) => Math.max(...rows.map((r) => (r[i] ?? "").length))) ?? [];
	for (const row of rows) console.log(row.map((cell, i) => (i === row.length - 1 ? cell : cell.padEnd(widths[i]!))).join("  "));
};

// `yard computers` and `yard remote computers` are `yard remote runners`: people call each machine a computer.
const [group, command, target] = positional[0] === "computers" ? ["remote", "runners", positional[1]] : positional[0] === "remote" && positional[1] === "computers" ? ["remote", "runners", positional[2]] : positional;
const project = flag("--project");

if (!group || group === "help" || own.includes("--help")) {
	console.log(USAGE);
	process.exit(0);
}

if (group === "whoami") {
	done(await ask({ op: "whoami" }), (d) => console.log(`${d.user ?? "?"}${d.email ? ` <${d.email}>` : ""} · ${d.role} in ${d.workspaceName} (${d.workspace})${d.project ? ` · project ${d.project}` : ""}`));
}

if (group === "repo" || group === "repos") {
	if ((command ?? "list") !== "list") fail("usage: yard repo list");
	// STATUS is what the repository's block on the canvas shows; an error says what failed and since when.
	const note = (r) => (r.status === "error" && r.error ? `${r.error}${r.errorAt ? ` · ${ago(r.errorAt)}` : ""}` : "");
	done(await ask({ op: "repos.list" }), (d) => {
		if (!d.repos.length) return console.log("No repositories are mounted in this workspace.");
		const notes = d.repos.some((r) => note(r));
		table([["REPO", "STATUS", "BRANCH", "NAME", ...(notes ? ["ERROR"] : [])], ...d.repos.map((r) => [r.repo, r.status, r.branch, r.fullName, ...(notes ? [note(r)] : [])])]);
	});
}

if (group === "chat" || group === "chats") {
	if (command === "message") {
		const usage = "usage: yard chat message <chat id|doc:<id>|project:<slug>> (--file <path> | -) [--no-wake]   (yard chat list shows the chats)";
		const from = flag("--file") ?? (own.includes("-") ? "-" : undefined);
		if (!target || target === "-" || !from) fail(usage);
		let text = "";
		try {
			text = from === "-" ? await new Response(Bun.stdin.stream()).text() : readFileSync(resolve(from), "utf8");
		} catch (err) {
			fail(`cannot read ${from === "-" ? "stdin" : from}: ${err.message ?? err}`);
		}
		if (!text.trim()) fail(`the message is empty. ${usage}`);
		const attachments = flags("--attach");
		done(await ask({ op: "chat.message", to: target, text, wake: !own.includes("--no-wake"), ...(attachments.length ? { attachments } : {}) }), (d) => {
			console.log(`Sent to “${d.title}” (${d.chat}): ${d.delivered === "queued" ? "queued behind its agent's current turn" : d.delivered === "started" ? "delivered; its agent is on it" : "delivered"}`);
			if (d.note) console.log(d.note);
		});
	}
	if ((command ?? "list") !== "list") fail("usage: yard chat list | message <chat|doc:<id>|project:<slug>> --file <path>|-");
	done(await ask({ op: "chat.list" }), (d) => {
		if (!d.chats.length) return console.log("No chats of yours in this workspace yet.");
		table([["CHAT", "ABOUT", "ITEM", "STATUS", "TITLE"], ...d.chats.map((c) => [c.chat, c.scope, c.item ?? "", c.status, c.title])]);
	});
}

if (group === "crew") {
	const usage = 'usage: yard crew run <rule> "<task>"|--file <path>|- [--agent <name>] [--role <role>] [--wait [--timeout <seconds>]] [--key <key>] | status [<child>] | cancel <child>';
	const showChild = (c) => {
		console.log(`${c.child}  ${c.state}  ${c.title}`);
		for (const q of c.questions ?? []) console.log(`  asks: ${q.question}`);
		if (c.reply && c.state !== "running") console.log(c.reply);
	};
	// `yard crew run` stays for one release beside `yard agent call` (plan 10), then goes.
	if (command === "status") {
		done(await ask({ op: "crew.status", ...(target ? { child: target } : {}) }), (d) => {
			if (!d.children.length) return console.log("This chat has no children.");
			for (const c of d.children) showChild(c);
		});
	}
	if (command === "cancel") {
		if (!target) fail(usage);
		done(await ask({ op: "crew.cancel", child: target }), (d) => console.log(`Stopped ${d.child}.`));
	}
	if (command !== "run" || !target) fail(usage);
	const from = flag("--file") ?? (own.includes("-") ? "-" : undefined);
	let task = positional[3];
	if (from) {
		try {
			task = from === "-" ? await new Response(Bun.stdin.stream()).text() : readFileSync(resolve(from), "utf8");
		} catch (err) {
			fail(`cannot read ${from === "-" ? "stdin" : from}: ${err.message ?? err}`);
		}
	}
	if (!task?.trim()) fail(usage);
	const started = await ask({ op: "crew.run", rule: target, task, ...(flag("--agent") ? { agent: flag("--agent") } : {}), ...(flag("--role") ? { role: flag("--role") } : {}), ...(flag("--key") ? { key: flag("--key") } : {}) });
	await waitForChild(started);
}

/** A child just started: printed, or with `--wait` followed until it is no longer running (or `--timeout`). */
async function waitForChild(started) {
	const showChild = (c) => {
		console.log(`${c.child}  ${c.state}  ${c.title}`);
		for (const q of c.questions ?? []) console.log(`  asks: ${q.question}`);
		if (c.reply && c.state !== "running") console.log(c.reply);
	};
	if (!own.includes("--wait") || !started.ok) {
		done(started, (d) => console.log(`${d.existing ? "Already started" : "Started"} ${d.child}: ${d.title}${d.computer ? ` (its commands run on ${d.computer})` : ""}. Its end wakes you; yard crew status shows it.`));
	}
	const seconds = Number(flag("--timeout") ?? 600);
	if (!(seconds > 0)) fail(`--timeout takes seconds, not ${flag("--timeout")}`);
	const until = Date.now() + seconds * 1000;
	for (;;) {
		const now = await ask({ op: "crew.status", child: started.data.child, waiting: true });
		if (!now.ok) done(now, () => {});
		const child = now.data.children[0];
		if (child.state !== "running") done({ ok: true, data: child }, showChild);
		if (Date.now() >= until) {
			// Not an error: the work goes on, and its end wakes the agent as usual.
			done({ ok: true, data: { ...child, timedOut: true } }, (c) => console.log(`${c.child} is still running after ${seconds} s; it goes on. Its end wakes you; yard crew status shows it.`));
		}
		await Bun.sleep(2000);
	}
}

if (group === "agent" || group === "agents") {
	const usage = "usage: yard agent list | call <agent> --task <file>|- [--computer <name>|any] [--wait [--timeout <seconds>]] [--key <key>]";
	if (command === "list") {
		done(await ask({ op: "agent.list" }), (d) => {
			for (const a of d.agents) {
				console.log(`${a.name}${a.lead ? " (lead)" : ""}  ${a.cli}${a.model ? ` ${a.model}` : ""}${a.computer ? `  on ${a.computer}` : ""}`);
				if (a.tags.length) console.log(`  tags: ${a.tags.join(", ")}`);
				if (a.firstFor.length) console.log(`  give it first: ${a.firstFor.join("; ")}`);
				const spec = (a.spec ?? "").split("\n").find((l) => l.trim());
				if (spec) console.log(`  ${spec.trim()}`);
			}
		});
	}
	if (command !== "call" || !target) fail(usage);
	const from = flag("--task") ?? (own.includes("-") ? "-" : undefined);
	if (!from) fail(usage);
	let task = "";
	try {
		task = from === "-" ? await new Response(Bun.stdin.stream()).text() : readFileSync(resolve(from), "utf8");
	} catch (err) {
		fail(`cannot read ${from === "-" ? "stdin" : from}: ${err.message ?? err}`);
	}
	if (!task.trim()) fail(usage);
	const started = await ask({ op: "agent.call", agent: target, task, ...(flag("--computer") ? { computer: flag("--computer") } : {}), ...(flag("--key") ? { key: flag("--key") } : {}) });
	await waitForChild(started);
}

if (group === "doc" || group === "docs") {
	if (command === "create" || command === "new" || command === "add") {
		const usage = 'usage: yard doc create "<title>" [--file <page.md>|-]   (makes a doc in Docs; the file is its page in Markdown, without the title)';
		if (!target?.trim() || target.startsWith("--")) fail(usage);
		const from = flag("--file");
		let markdown = "";
		if (from) {
			try {
				markdown = from === "-" ? await new Response(Bun.stdin.stream()).text() : readFileSync(resolve(from), "utf8");
			} catch (err) {
				fail(`cannot read ${from === "-" ? "stdin" : from}: ${err.message ?? err}`);
			}
		}
		if (markdown.length > 200_000) fail("The page is over 200000 characters: split it into several docs.");
		done(await ask({ op: "docs.create", title: target, markdown }), (d) => console.log(`Made the doc "${d.title}" (${d.id})${d.file ? `\n  file: ~/workspace/${d.file}` : ""}\n  link: ${d.link}`));
	}
	if (command === "edit") {
		const usage = "usage: yard doc edit <doc id or title> --after <file|-> [--before <file>]   (applied with Undo when asked for, else proposed; without --before it is added after this turn's previous edit, else at the end)";
		const beforeFile = flag("--before");
		const afterFile = flag("--after");
		if (!target || !afterFile) fail(usage);
		const readOf = async (from) => {
			try {
				return from === "-" ? await new Response(Bun.stdin.stream()).text() : readFileSync(resolve(from), "utf8");
			} catch (err) {
				return fail(`cannot read ${from === "-" ? "stdin" : from}: ${err.message ?? err}`);
			}
		};
		const before = beforeFile ? await readOf(beforeFile) : "";
		const after = await readOf(afterFile);
		done(await ask({ op: "docs.edit", doc: target, before, after }), (d) => console.log(d.mode === "direct" ? `Edited ${d.doc} (edit ${d.edit}): it is in the doc now; Undo is in the chat.` : `Proposed edit ${d.edit} to ${d.doc}: it applies when someone accepts it.`));
	}
	fail('usage: yard doc create "<title>" [--file <page.md>|-]  |  yard doc edit <doc id or title> --after <file|-> [--before <file>]');
}

if (group === "project" || group === "projects") {
	if (command === "create" && flag("--batch")) {
		const usage = "usage: yard project create --batch <file.jsonl|-> [--parent <project>] [--base main]";
		const from = flag("--batch")!;
		let raw = "";
		try {
			raw = from === "-" ? await new Response(Bun.stdin.stream()).text() : readFileSync(resolve(from), "utf8");
		} catch (err) {
			fail(`cannot read ${from === "-" ? "stdin" : from}: ${err.message ?? err}`);
		}
		const items = raw
			.split("\n")
			.map((line, at) => [line.trim(), at + 1] as const)
			.filter(([line]) => line)
			.map(([line, no]) => {
				try {
					const item = JSON.parse(line);
					if (!item || typeof item.title !== "string" || !item.title.trim()) fail(`line ${no}: give a "title". ${usage}`);
					return { title: item.title.trim().slice(0, 80), instructions: typeof item.instructions === "string" ? item.instructions : "", ...(Array.isArray(item.repos) ? { repos: item.repos } : {}) };
				} catch {
					return fail(`line ${no} is not JSON: one {"title", "instructions"} object per line. ${usage}`);
				}
			});
		if (!items.length) fail(`the batch is empty. ${usage}`);
		const parent = flag("--parent");
		const base = flag("--base");
		if (base && base !== "main" && base !== "parent") fail(`--base is main or parent with --batch. ${usage}`);
		if (!json) console.error(`Creating ${items.length} sub-projects…`);
		done(await ask({ op: "projects.createBatch", items, ...(parent ? { parent } : {}), ...(base ? { base } : {}) }, 600_000), (d) => {
			console.log(`Created ${d.created.length} sub-projects of ${d.parent}:`);
			for (const c of d.created) console.log(`  ${c.project}  ${c.title}`);
			console.log("None of them is started: each one's agent writes its spec once someone opens it.");
		});
	}
	if (command === "family") {
		done(await ask({ op: "projects.family", ...(project ? { project } : {}) }), (d) => {
			const rows = [...(d.parent ? [["parent", d.parent]] : []), ...d.siblings.map((s) => ["sibling", s]), ...d.children.map((c) => ["sub-project", c])];
			if (!rows.length) return console.log(`${d.project} has no family: no parent, no siblings and no sub-projects.`);
			table([["RELATION", "PROJECT", "STATUS", "BRANCH", "TITLE", "ABOUT"], ...rows.map(([rel, m]) => [rel, m.project, m.status, m.branch ?? "-", m.title, m.about])]);
		});
	}
	if (command === "create") {
		const usage = 'usage: yard project create --title "<title>" [--instructions <file>|-] [--repo <repo>[@<branch>]]… [--base <branch>] [--attach <path>]… [--parent <project>|--top-level]';
		const title = flag("--title");
		const from = flag("--instructions");
		if (!title) fail(usage);
		// Without instructions the project is empty: set up, not started, with no spec draft.
		let instructions = "";
		if (from) {
			try {
				instructions = from === "-" ? await new Response(Bun.stdin.stream()).text() : readFileSync(resolve(from), "utf8");
			} catch (err) {
				fail(`cannot read ${from === "-" ? "stdin" : from}: ${err.message ?? err}`);
			}
			if (!instructions.trim()) fail(`the instructions are empty: leave --instructions out for an empty project. ${usage}`);
		}
		// `--repo <repo>@<branch>`: work on that existing branch of the repository as it is.
		const onBranch: Record<string, string> = {};
		const repos = flags("--repo").map((value) => {
			const at = value.indexOf("@");
			if (at < 0) return value;
			const [repo, branch] = [value.slice(0, at), value.slice(at + 1)];
			if (!repo || !branch) fail(`--repo ${value}: give <repo>@<branch>. ${usage}`);
			onBranch[repo] = branch;
			return repo;
		});
		const attachments = flags("--attach");
		const base = flag("--base");
		if (!json) console.error(`Creating ${title}…`);
		done(
			await ask({ op: "projects.create", title, instructions, ...(repos.length ? { repos } : {}), ...(Object.keys(onBranch).length ? { onBranch } : {}), ...(base ? { base } : {}), ...(attachments.length ? { attachments } : {}), ...(project ? { followUpOf: project } : {}), ...(flag("--parent") ? { parent: flag("--parent") } : {}), ...(own.includes("--top-level") ? { topLevel: true } : {}) }, 600_000),
			(d) => {
				console.log(`Created ${d.project}: ${d.title}${d.parent ? ` (a sub-project of ${d.parent})` : ""}`);
				console.log(d.url);
				for (const w of d.worktrees) console.log(`  ${w.repo}  ${w.mode}  ${onBranch[w.repo] ? `on ${w.branch}` : `${w.branch} from ${w.base}`}`);
				console.log("It is not started: its agent writes the spec once someone opens it and sends a message or edits spec.md.");
			},
		);
	}
	if (command === "message" || command === "note") {
		const usage = command === "message" ? "usage: yard project message (<project> | --parent | --siblings | --children) (--file <path> | -) [--no-wake]   (yard project list shows the projects)" : 'usage: yard project note (<project> | --parent | --siblings | --children) --title "<title>" (--file <path> | -)   (yard project list shows the projects)';
		const from = flag("--file") ?? (own.includes("-") ? "-" : undefined);
		const title = flag("--title");
		// `--parent`, `--siblings`, `--children` stand for the project's family, in place of a name. A bare `--parent` has no value here.
		const family = own.includes("--siblings") ? "siblings" : own.includes("--children") ? "children" : own.includes("--parent") ? "parent" : undefined;
		const named = family ? undefined : target;
		if ((!named && !family) || named === "-" || !from || positional.filter((a) => a !== "-").length > 3 || (command === "note" && !title)) fail(usage);
		if (named && named === process.env.YARD_CONTAINER) fail(`${named} is this project; name another one. ${usage}`);
		let text = "";
		try {
			text = from === "-" ? await new Response(Bun.stdin.stream()).text() : readFileSync(resolve(from), "utf8");
		} catch (err) {
			fail(`cannot read ${from === "-" ? "stdin" : from}: ${err.message ?? err}`);
		}
		if (!text.trim()) fail(`the ${command} is empty. ${usage}`);
		if (command === "message") {
			const say = (d) => {
				const said = d.waiting ? "waiting until it starts" : d.delivered === "queued" ? "queued behind its agent's current turn" : d.delivered === "started" ? "delivered; its agent is on it" : "delivered";
				console.log(`Sent to ${d.project}: ${said}`);
				console.log(d.url);
				if (d.file) console.log(`Also on its canvas as ${d.file}: its agent reads it in full when it starts.`);
				if (d.note) console.log(d.note);
			};
			done(await ask({ op: "projects.message", ...(family ? { family } : { to: named }), text, wake: !own.includes("--no-wake") }), (d) => (d.sent ? d.sent.forEach(say) : say(d)));
		}
		done(await ask({ op: "projects.note", ...(family ? { family } : { to: named }), title, markdown: text }), (d) => {
			for (const one of d.noted ?? [d]) {
				console.log(`Added ${one.file} to ${one.project}`);
				console.log(one.url);
			}
		});
	}
	if ((command ?? "list") !== "list") fail('usage: yard project list | family | create --title "<title>" --instructions <file>|- | create --batch <file.jsonl> | message <project>|--siblings --file <path>|- | note <project>|--siblings --title "<title>" --file <path>|-');
	done(await ask({ op: "projects.list" }), (d) => (d.projects.length ? table([["PROJECT", "STATUS", "TITLE"], ...d.projects.map((p) => [`${"  ".repeat(p.depth ?? 0)}${p.project}`, p.status, p.title])]) : console.log("No open projects.")));
}

if (group === "comments" || group === "comment") {
	const usage = 'usage: yard comments list [--all] | resolve <thread> [--note "<what was done>"] | reply <thread> "<text>"';
	const sideOf = (t: { side: string; line: number }) => (t.side === "old" ? `removed line ${t.line}` : `line ${t.line}`);
	const print = (t: any) => {
		const state = [t.resolved ? `resolved${t.resolvedBy ? ` by ${t.resolvedBy}` : ""}` : "open", ...(t.outdated ? ["outdated: the line changed since"] : []), ...(t.sentAt ? [`sent to the agent ${ago(t.sentAt)}`] : [])];
		console.log(`${t.id}  ${t.repo}  ${t.path}:${t.line} (${sideOf(t)})  ${state.join(" · ")}`);
		console.log(`  > ${t.quote}`);
		for (const c of t.comments) console.log(`  ${c.author}${c.agent ? " (agent)" : ""}: ${c.text.replace(/\n/g, "\n    ")}`);
	};
	if ((command ?? "list") === "list") {
		done(await ask({ op: "comments.list", ...(own.includes("--all") ? { all: true } : {}) }), (d) => {
			if (!d.threads.length) return console.log(own.includes("--all") ? "No comments on this project's diff." : "No open comments on this project's diff.");
			d.threads.forEach((t: any, i: number) => {
				if (i) console.log("");
				print(t);
			});
			console.log(`\nResolve what you addressed: yard comments resolve <id> --note "<what was done>"`);
		});
	}
	if (command === "resolve") {
		const note = flag("--note");
		if (!target || positional.length > 3 || (own.includes("--note") && !note?.trim())) fail(usage);
		done(await ask({ op: "comments.resolve", thread: target, ...(note?.trim() ? { note } : {}) }), (d) => {
			console.log(`Resolved ${d.id} (${d.path}:${d.line})${d.resolvedBy ? ` as ${d.resolvedBy}` : ""}`);
			console.log(d.url);
		});
	}
	if (command === "reply" || command === "answer") {
		const text = positional[3];
		if (!target || !text?.trim() || positional.length > 4) fail(usage);
		done(await ask({ op: "comments.reply", thread: target, text }), (d) => {
			console.log(`Answered in ${d.id} (${d.path}:${d.line})`);
			console.log(d.url);
		});
	}
	fail(usage);
}

if (group === "task" || group === "tasks") {
	const usage = 'usage: yard task list [--all] | add "<title>" [--body "<text>"] [--agent <name>|--rule <name>] [--when-free] | show <T-42> | update <T-42> [--status todo|doing|review|done|dropped] [--note "<text>"] | comment <T-42> "<text>"';
	const line = (t: any) => [t.ref, t.status, t.assignee ?? "—", [t.cycle, t.plannedOn && `week of ${t.plannedOn}`, t.dueOn && `due ${t.dueOn}`].filter(Boolean).join(" · ") || "backlog", t.title];
	const print = (t: any) => {
		console.log(`${t.ref}  ${t.title}`);
		console.log(`  ${t.status} · ${t.assignee ?? "no one"} · ${[t.cycle ?? "backlog", t.plannedOn && `week of ${t.plannedOn}`, t.dueOn && `due ${t.dueOn}`].filter(Boolean).join(" · ")}`);
		if (t.body) console.log(`\n${t.body}`);
		if (t.comments?.length) console.log("");
		for (const c of t.comments ?? []) console.log(`  ${c.author}${c.agent ? " (agent)" : ""}, ${ago(c.at)}: ${c.text.replace(/\n/g, "\n    ")}`);
		if (t.attached?.length) {
			console.log("\nAttached");
			for (const thing of t.attached) {
				console.log(`  ${thing.kind}: ${thing.title}`);
				for (const f of thing.files) {
					const lines = f.lines ? `#L${f.lines.from}${f.lines.to ? `-${f.lines.to}` : ""}` : "";
					console.log(`    ${f.repo ? `${f.repo}/` : ""}${f.path}${lines}`);
					const excerpt = f.repo && f.lines ? excerptOf(join(taskDir(), f.repo, f.path), f.lines) : null;
					if (excerpt) console.log(excerpt.replace(/^/gm, "      "));
				}
			}
		}
		console.log(t.url);
	};
	if ((command ?? "list") === "list") {
		done(await ask({ op: "task.list", ...(own.includes("--all") ? { all: true } : {}) }), (d) => (d.tasks.length ? table([["TASK", "STATUS", "ASSIGNEE", "WHEN", "TITLE"], ...d.tasks.map(line)]) : console.log(`No ${own.includes("--all") ? "" : "open "}tasks for ${d.scope}.`)));
	}
	if (!target) fail(usage);
	if (command === "add") {
		const agent = flag("--agent");
		const rule = flag("--rule");
		if (!target.trim() || positional.length > 3 || (agent && rule)) fail(usage);
		done(await ask({ op: "task.add", title: target, ...(flag("--body") ? { body: flag("--body") } : {}), ...(agent ? { agent } : {}), ...(rule ? { rule } : {}), ...(own.includes("--when-free") ? { whenFree: true } : {}) }), print);
	}
	if (command === "show") done(await ask({ op: "task.show", task: target }), print);
	if (command === "update") {
		const status = flag("--status");
		const note = flag("--note");
		if ((!status && !note?.trim()) || (own.includes("--note") && !note?.trim())) fail(usage);
		done(await ask({ op: "task.update", task: target, ...(status ? { status } : {}), ...(note?.trim() ? { note } : {}) }), print);
	}
	if (command === "comment") {
		const text = positional[3];
		if (!text?.trim() || positional.length > 4) fail(usage);
		done(await ask({ op: "task.comment", task: target, text }), print);
	}
	fail(usage);
}

if (group === "item" || group === "items") {
	const usage = 'usage: yard item show <KEY-n> | create "<title>" [--file <md>|-] [--start] | attach <KEY-n> | describe <KEY-n> (--file <md>|-) [--base <version>]';
	const print = (d: any) => {
		console.log(`${d.key}  ${d.title}`);
		console.log(`  ${d.status} · description ${d.version ? `v${d.version}` : "not saved yet"}${d.updatedBy ? ` by ${d.updatedBy}` : ""}${d.updatedAt ? `, ${ago(d.updatedAt)}` : ""}${d.changed === false ? " (the same text: nothing saved)" : ""}`);
		console.log(d.description?.trim() ? `\n${d.description.trim()}\n` : "\nNo description yet: yard item describe adds one.\n");
		console.log(d.url);
	};
	if (!target) fail(usage);
	if (command === "show") done(await ask({ op: "item.show", item: target }), print);
	if (command === "attach") done(await ask({ op: "item.attach", item: target }), (d) => console.log(`This chat is now the chat of ${d.key}  ${d.title}\n  ${d.url}`));
	if (command === "create") {
		const from = flag("--file") ?? (own.includes("-") ? "-" : undefined);
		const markdown = !from ? "" : from === "-" ? await new Response(Bun.stdin.stream()).text() : readFileSync(resolve(from), "utf8");
		const start = own.includes("--start");
		done(await ask({ op: "item.create", title: target, markdown, start }), (d) => {
			console.log(`Made ${d.key}  ${d.title}${d.attached ? "; this chat is attached to it" : ""}\n  ${d.url}`);
			if (start) console.log(d.notStarted ? `  No agent started on it: ${d.notStarted}` : "  An agent starts on it now.");
		});
	}
	if (command === "describe") {
		const from = flag("--file") ?? (own.includes("-") ? "-" : undefined);
		const base = flag("--base");
		if (!from || (base !== undefined && !/^\d+$/.test(base))) fail(usage);
		const markdown = from === "-" ? await new Response(Bun.stdin.stream()).text() : readFileSync(resolve(from), "utf8");
		if (markdown.length > 100_000) fail("The description is over 100000 characters: put the detail in a doc and link it.");
		done(await ask({ op: "item.describe", item: target, markdown, ...(base !== undefined ? { base: Number(base) } : {}) }), print);
	}
	fail(usage);
}

if (group === "automation" || group === "automations") {
	if (command !== "create" || !target) fail('usage: yard automation create "<title>"');
	done(await ask({ op: "automation.create", title: target }), (d) => console.log(`Made the empty draft "${d.title}"\n  folder: ~/workspace/${d.path}/\n  ${d.url}\n\n${d.instructions}`));
}

if (group === "research") {
	const usage = 'usage: yard research search "<words>" | list [--scope mine|shared|org] | show <ref> [--depth overview|details|deep] | new "<title>" (--file <md>|-) [--category <A/B>] [--source "<title> | <authors, year> | <what it shows> <url>"]… | update <ref> (--file <md>|-) | cite <ref> [--item <T-42>|--file <path>] | share <ref> --scope project|projects [--to <project>]… [--pinned] | example add <ref> --kind <kind> --title "<title>" --dir <folder> [--entry <file>] [--viewer auto|three|web|files|<mod>/<view>]';
	const pick = (name: string) => (flag(name) ? { [name.slice(2).replace(/-(\w)/g, (_, c: string) => c.toUpperCase())]: flag(name) } : {});
	const row = (r: any) => [r.id, `v${r.version}${r.stale ? " stale" : ""}`, r.layer, r.via ?? "-", r.category, r.title];
	const list = (d: any) => (d.research.length ? table([["ID", "VERSION", "LAYER", "VIA", "CATEGORY", "TITLE"], ...d.research.map(row)]) : console.log("No research found. File what you learn with yard research new."));
	const markdownIn = async (): Promise<string> => {
		const from = flag("--file") ?? (own.includes("-") ? "-" : undefined);
		if (!from) fail(usage);
		const text = from === "-" ? await new Response(Bun.stdin.stream()).text() : readFileSync(resolve(from), "utf8");
		if (text.length > 60_000) fail("The doc is over 60000 characters: split it into smaller research docs.");
		return text;
	};
	// `--source "Title https://…"`: the last word is the link when it is one.
	const sources = () =>
		flags("--source").map((s) => {
			const words = s.trim().split(/\s+/);
			const last = words.at(-1) ?? "";
			return /^https?:\/\//.test(last) && words.length > 1 ? { title: words.slice(0, -1).join(" "), url: last } : /^https?:\/\//.test(last) ? { title: last, url: last } : { title: s.trim() };
		});
	const showOne = (d: any) => {
		const r = d.research;
		console.log(`${r.id}  ${r.title}`);
		console.log(`  ${r.layer} · ${r.category} · v${r.version}${d.pinnedVersion ? ` (pinned at v${d.pinnedVersion}${d.newerVersion ? ", newer exists" : ""})` : ""}${r.stale ? " · stale" : ""}${r.madeIn ? ` · made in ${r.madeIn}` : ""}`);
		if (r.summary) console.log(`\n${r.summary}`);
		if (d.markdown !== undefined) console.log(`\n${d.markdown ?? "(the doc cannot be read now: its computer is offline)"}`);
		if (d.sources?.length) {
			console.log("\nSources");
			// As `--source` takes them, so an update can give them back.
			d.sources.forEach((s: any, i: number) => console.log(`  [${i + 1}] ${s.title}${s.by || s.note ? ` | ${s.by ?? ""}` : ""}${s.note ? ` | ${s.note}` : ""}${s.url ? ` ${s.url}` : ""}`));
		}
		if (d.examples?.length) {
			console.log("\nExamples");
			for (const e of d.examples) console.log(`  ${e.id}  ${e.kind}  ${e.status}  ${e.title}  ${e.path}`);
		}
		if (d.related?.length) {
			console.log("\nRelated");
			for (const x of d.related) console.log(`  ${x.id}  ${x.title}${x.linked ? " (linked)" : ""}`);
		}
	};
	if ((command ?? "list") === "list") done(await ask({ op: "research.list", ...pick("--layer"), ...pick("--category"), ...pick("--scope") }), list);
	if (command === "search") {
		const query = positional.slice(2).join(" ").trim();
		if (!query) fail(usage);
		done(await ask({ op: "research.search", query, ...pick("--layer"), ...pick("--category") }), list);
	}
	if (command === "example") {
		const ref = positional[3];
		if (target !== "add" || !ref || !flag("--kind") || !flag("--title") || !flag("--dir")) fail(usage);
		const work = join(homedir(), "workspace");
		const full = resolve(flag("--dir")!);
		if (full !== work && !full.startsWith(`${work}${sep}`)) fail(`--dir must be a folder in ${work}.`);
		const dir = full.slice(work.length + 1).replaceAll(sep, "/");
		if (!dir) fail("--dir must be a folder in the project, not the whole of it.");
		const manifest = existsSync(join(full, "example.json")) ? (JSON.parse(readFileSync(join(full, "example.json"), "utf8")) as Record<string, unknown>) : {};
		const from = (key: string) => (manifest[key] !== undefined ? { [key]: manifest[key] } : {});
		done(
			await ask({ op: "research.example.add", ref, kind: flag("--kind"), title: flag("--title"), dir, ...from("entry"), ...from("viewer"), ...from("params"), ...from("measurements"), ...from("citations"), ...pick("--entry"), ...pick("--viewer") }, 330_000),
			(d) => console.log(`${d.example.id}  ${d.example.kind}  ${d.example.status}  ${d.example.title}\n  ${d.example.path}`),
		);
	}
	if (!target) fail(usage);
	if (command === "show") done(await ask({ op: "research.show", ref: target, ...pick("--depth") }), showOne);
	if (command === "new") {
		const days = flag("--refresh-days");
		const markdown = await markdownIn();
		const tags = flags("--tag");
		done(
			await ask({ op: "research.new", title: target, ...pick("--layer"), ...pick("--category"), markdown, sources: sources(), ...(tags.length ? { tags } : {}), ...pick("--summary"), ...pick("--scope"), ...(days ? { refreshDays: Number(days) } : {}) }),
			(d) => console.log(`Filed ${d.research.id}  ${d.research.title} under ${d.research.category} (${d.research.via === "org" ? "org library" : "this project"})`),
		);
	}
	if (command === "update") {
		const markdown = await markdownIn();
		const list = sources();
		done(await ask({ op: "research.update", ref: target, markdown, ...(list.length ? { sources: list } : {}), ...pick("--summary"), ...pick("--category") }), (d) => console.log(`${d.research.id} is now v${d.research.version}`));
	}
	if (command === "cite") {
		if (flag("--item") && flag("--file")) fail(usage);
		done(await ask({ op: "research.cite", ref: target, ...pick("--item"), ...pick("--file") }), (d) => console.log(`Recorded the use of ${d.research}${d.objectId ? ` for ${flag("--item") ?? flag("--file")}` : ""}.`));
	}
	if (command === "share") {
		const scope = flag("--scope");
		const to = flags("--to");
		if (!scope) fail(usage);
		done(await ask({ op: "research.share", ref: target, scope, ...(to.length ? { projects: to } : {}), ...(own.includes("--pinned") ? { pinned: true } : {}) }), (d) => console.log(`${d.research} is shared as ${d.scope}${d.projects ? ` with ${d.projects} project${d.projects === 1 ? "" : "s"}` : ""}.`));
	}
	fail(usage);
}

if (group === "conversation" || group === "conversations") {
	const usage = "usage: yard conversation read <conversation id> [--before <seq>] [--thread <message id>] [--limit 50]";
	if (command !== "read" || !target) fail(usage);
	const before = flag("--before");
	const thread = flag("--thread");
	const limit = flag("--limit");
	if ((before && !/^\d+$/.test(before)) || (limit && !/^\d+$/.test(limit))) fail(usage);
	done(await ask({ op: "conversation.read", conversation: target, ...(before ? { before: Number(before) } : {}), ...(thread ? { thread } : {}), ...(limit ? { limit: Number(limit) } : {}) }), (d) => {
		for (const l of d.lines) console.log(l);
		if (!d.lines.length) console.log("No messages there.");
		else if (d.more) console.log(`(older ones: --before ${String(d.lines[0]).match(/#(\d+)/)?.[1] ?? ""})`);
	});
}

if (group === "proposal" || group === "proposals") {
	const usage = "usage: yard proposal project --file <json> | change --file <json> | update <proposal id> --file <json>";
	const file = flag("--file");
	if (!file) fail(usage);
	let payload: unknown;
	try {
		payload = JSON.parse(readFileSync(file === "-" ? 0 : file, "utf8"));
	} catch (err) {
		fail(`Could not read ${file} as JSON: ${(err as Error).message}`);
	}
	const shown = (d: any) => console.log(`Proposal ${d.id}: ${d.state === "applied" ? "applied at once by one of the owner's approval rules (they can undo it)" : "posted; it waits for a person to confirm it"}`);
	if (command === "project" || command === "change") done(await ask({ op: "proposal.create", kind: command, payload }), shown);
	if (command === "update" && target && target !== file) done(await ask({ op: "proposal.update", id: target, payload }), shown);
	fail(usage);
}

if (group === "git") {
	if (command !== "push") fail("usage: yard git push [--project <name>]");
	if (!json) console.error("Pushing through Yard…");
	done(await ask({ op: "git.push", ...(project ? { project } : {}) }), (d) => {
		for (const r of d.repos) console.log(`${r.repo}: ${r.branch}`);
	});
}

if (group === "worktree" || group === "worktrees") {
	const showList = (d) => {
		if (d.worktrees.length) table([["REPO", "MODE", "BRANCH", "PATH"], ...d.worktrees.map((w) => [w.repo, w.mode, w.mode === "worktree" && w.base ? `${w.branch} from ${w.base}` : w.branch, w.mode === "removed" ? `none (yard worktree add ${w.repo} checks it out again)` : `~/workspace/${d.project}/${w.repo}`])]);
		else console.log(`The project ${d.project} has no repositories yet: yard worktree add <repo>.`);
		// Checkouts made with `git worktree add`: Yard does not push them or show their changes.
		if (d.unmanaged?.length) {
			console.log(`\nNot managed by Yard (made with git worktree add): nothing in them is pushed or reviewed. Commit the work on the project's branch in its own checkout, then remove them with git worktree remove.`);
			table([["REPO", "BRANCH", "PATH"], ...d.unmanaged.map((w) => [w.repo, w.branch ?? "detached", `~/workspace/${d.project}/${w.path}`])]);
		}
	};
	if ((command ?? "list") === "list") done(await ask({ op: "worktrees.list", ...(project ? { project } : {}) }), showList);
	if (command === "order") {
		const order = own.filter((a) => !a.startsWith("-") && a !== project);
		if (!order.length) fail("usage: yard worktree order <repo>… [--project <name>]   (first deploys first)");
		done(await ask({ op: "worktrees.order", ...(project ? { project } : {}), repos: order }), (d) => console.log(`Deploy order of ${d.project}: ${d.order.map((r, i) => `${i + 1}. ${r}`).join("  ")}`));
	}
	if (command === "add") {
		if (!target) fail("usage: yard worktree add <repo> [--base <branch>] [--readonly] [--project <name>]   (yard repo list shows the repositories)");
		const readonly = args.includes("--readonly");
		const base = flag("--base");
		if (!json) console.error(`Checking ${target} out${readonly ? " read-only" : ""}${base ? ` from ${base}` : ""}…`);
		const result = await ask({ op: "worktrees.add", repo: target, ...(readonly ? { readonly: true } : {}), ...(base ? { base } : {}), ...(project ? { project } : {}) });
		if (result.ok && result.data?.pending) {
			// Still cloning: Yard carries on and the checkout appears in the project's list.
			const until = Date.now() + 15 * 60_000;
			while (Date.now() < until) {
				await Bun.sleep(3_000);
				const list = await ask({ op: "worktrees.list", project: result.data.project });
				const found = list.ok ? list.data.worktrees.find((w) => w.repo === target && (readonly || w.mode === "worktree")) : null;
				if (found) done({ ok: true, data: { project: result.data.project, repo: target, mode: found.mode, branch: found.branch, path: `~/workspace/${result.data.project}/${target}` } }, (d) => console.log(`${d.repo} is checked out at ${d.path} (${d.mode}, ${d.branch}).`));
			}
			fail(`${target} is not checked out yet; yard worktree list shows when it is.`);
		}
		if (result.ok && result.data?.mode === "removed") fail(`${target} could not be checked out again; yard worktree list shows its state.`);
		done(result, (d) => console.log(`${d.repo} is checked out at ${d.path} (${d.mode}, ${d.branch}).`));
	}
	if (command === "fetch") {
		if (!json) console.error(`Fetching ${target ?? "every checkout"}…`);
		done(await ask({ op: "worktrees.fetch", ...(target ? { repo: target } : {}), ...(project ? { project } : {}) }), (d) =>
			table([["REPO", "BASE", "AHEAD", "BEHIND"], ...d.fetched.map((f) => [f.repo, f.base, String(f.ahead), String(f.behind)])]),
		);
	}
	fail("usage: yard worktree list | add <repo> | fetch [<repo>]");
}

if (group === "app" || group === "apps") {
	const scoped = project ? { project } : {};
	/** `<repo>/<app>` → the request's `app`. */
	const appRef = (ref: string | undefined, usage: string) => {
		const m = ref?.match(/^([A-Za-z0-9._-]+)\/([a-z0-9-]+)$/);
		if (!m) fail(`usage: ${usage}  (<repo>/<app>, as yard app list shows)`);
		return { repo: m[1], name: m[2] };
	};
	const showApps = (d) => {
		if (d.blocked) console.log(`! ${d.blocked}`);
		if (!d.apps.length) return console.log("This project has no apps yet. Propose one: yard app config set <repo> <file.json>.");
		table([
			["APP", "KIND", "FROM", "STATE", "URLS"],
			...d.apps.map((a) => [`${a.repo}/${a.name}`, a.spec.kind, a.source, a.missing.length ? "not on this branch" : (a.instance?.state ?? "not started"), (a.instance?.urls ?? []).map((u) => u.url).join(" ") || "-"]),
		]);
		for (const a of d.apps) if (a.instance?.error) console.log(`${a.repo}/${a.name}: ${a.instance.error}`);
		for (const a of d.apps) {
			for (const link of a.deviceLinks ?? []) console.log(`${a.repo}/${a.name} on a device (${link.label}): ${link.url}`);
			if (a.deviceLinksPending) console.log(`${a.repo}/${a.name} on a device: starts with the apps (yard app links ${a.repo}/${a.name} once they run)`);
			if (a.linkWarning) console.log(`! ${a.repo}/${a.name}: ${a.linkWarning}`);
		}
	};
	const nInt = (v: string | undefined) => (v === undefined ? undefined : Number.parseInt(v, 10));
	if ((command ?? "list") === "list") done(await ask({ op: "apps.list", ...scoped }), showApps);
	if (command === "start" || command === "stop" || command === "restart" || command === "reset") {
		const all = args.includes("--all") || !target;
		const request = { op: `apps.${command}`, ...scoped, ...(all ? {} : { app: appRef(target, `yard app ${command} [<repo>/<app>|--all]`) }), ...(command === "reset" && args.includes("--keep-data") ? { keepData: true } : {}) };
		// Packing and building can take a while: Yard answers `pending` and the states are read until they settle.
		const result = await ask(request, 10 * 60_000);
		if (result.ok && result.data?.pending) {
			console.log("Working on it (packing the source and handing it to the computer that hosts the apps)…");
			const until = Date.now() + 10 * 60_000;
			for (;;) {
				await Bun.sleep(3000);
				const list = await ask({ op: "apps.list", ...scoped });
				const busy = list.ok && list.data.apps.some((a) => ["pending", "fetching", "building", "starting"].includes(a.instance?.state));
				if (!list.ok || !busy || Date.now() > until) done(list, showApps);
			}
		}
		done(result, showApps);
	}
	if (command === "links") {
		const app = appRef(target, "yard app links <repo>/<app> [--qr]");
		done(await ask({ op: "apps.links", ...scoped, app, qr: args.includes("--qr") }), (d) => {
			if (!d.configured) return console.log(`${d.app} has no device links. Add "deviceLinks" to its config, such as { "label": "Development build", "url": "exp+<scheme>://expo-development-client/?url={{app.${app.name}.url|urlencode}}" }.`);
			if (d.pending) return console.log(`${d.app}: starts with the apps. Its device links are shown once it and the apps they name run (yard app start ${d.app}).`);
			for (const link of d.links) {
				console.log(`${link.label}: ${link.url}`);
				if (link.qr) console.log(`\n${link.qr.join("\n")}\n`);
			}
			if (d.linkWarning) console.log(`! ${d.linkWarning}`);
		});
	}
	if (command === "logs") {
		const app = appRef(target, "yard app logs <repo>/<app> [--tail 200] [--follow]");
		const print = (lines) => {
			for (const l of lines) console.log(l.stream === "run" ? l.text : `[${l.stream}] ${l.text}`);
		};
		const first = await ask({ op: "apps.logs", ...scoped, app, tail: nInt(flag("--tail")) ?? 200 });
		if (!first.ok || !args.includes("--follow")) done(first, (d) => print(d.lines));
		print(first.data.lines);
		let since = first.data.lines.at(-1)?.seq ?? 0;
		for (;;) {
			await Bun.sleep(1500);
			const next = await ask({ op: "apps.logs", ...scoped, app, since, tail: 2000 });
			if (!next.ok) fail(next.error ?? "refused");
			const fresh = next.data.lines.filter((l) => l.seq > since);
			print(fresh);
			since = fresh.at(-1)?.seq ?? since;
		}
	}
	if (command === "db") {
		const [, , sub, ref, extra] = positional;
		const printRows = (d) => {
			if (!d.rows.length) console.log("(no rows)");
			else table([d.columns, ...d.rows.map((r) => r.map((v) => (v === null ? "NULL" : String(v).replace(/\s+/g, " ").slice(0, 80))))]);
			if (d.truncated) console.log("… more rows: use --offset / --limit, or a narrower query");
		};
		if (sub === "tables") done(await ask({ op: "apps.db.tables", ...scoped, app: appRef(ref, "yard app db tables <repo>/<app>") }), (d) => table([["SCHEMA", "TABLE", "ROWS"], ...d.tables.map((t) => [t.schema, t.name, t.rows === null ? "?" : String(t.rows)])]));
		if (sub === "rows") {
			if (!extra) fail("usage: yard app db rows <repo>/<app> <table> [--limit 50] [--offset 0]");
			done(await ask({ op: "apps.db.rows", ...scoped, app: appRef(ref, "yard app db rows <repo>/<app> <table>"), table: extra, limit: nInt(flag("--limit")) ?? 50, offset: nInt(flag("--offset")) ?? 0 }), printRows);
		}
		if (sub === "query") {
			if (!extra) fail('usage: yard app db query <repo>/<app> "<select …>"');
			done(await ask({ op: "apps.db.query", ...scoped, app: appRef(ref, "yard app db query <repo>/<app> <sql>"), sql: extra }, 30_000), printRows);
		}
		fail("usage: yard app db tables | rows | query");
	}
	if (command === "env") {
		done(await ask({ op: "apps.env", ...scoped, app: appRef(target, "yard app env <repo>/<app>") }), (d) => {
			const from = (s) => (s.kind === "row" ? `${s.layer} env (${s.scope === "all" ? "all apps" : s.scope === "repo" ? "this repository" : "this app"})` : s.kind === "link" ? `link to ${s.app}` : s.kind === "database" ? `database ${s.app}` : s.kind === "spec" ? "the app's config" : "injected");
			const shown = (v) => (v.status === "needs-value" && v.value === null ? "(no value)" : v.secret ? (v.value === null && v.status === "ok" && v.source.kind === "database" ? "(secret, set at its first start)" : "(secret)") : `${v.value}${v.raw ? `  <- ${v.raw}` : ""}`);
			console.log(`# ${d.repo}/${d.app}: ${d.vars.length} variables${d.issues ? `, ${d.issues} to fix` : ""}`);
			table([["NAME", "VALUE", "FROM", "STATUS"], ...d.vars.map((v) => [v.name, shown(v), from(v.source), v.status === "ok" ? "ok" : `${v.status}: ${v.detail ?? ""}`])]);
			if (d.issues) console.log("\nA person sets missing values on the app (its settings, Environment). A broken link names an app that does not exist in this repository: fix the name in the app's env.");
		});
	}
	if (command === "config") {
		const [, , sub, repo, file] = positional;
		if ((sub ?? "show") === "show") {
			done(await ask({ op: "apps.config.show", ...scoped, ...(repo ? { repo } : {}) }), (d) => {
				for (const a of d.apps) {
					console.log(`# ${a.repo}/${a.name} — from the ${a.source} layer${a.overrides ? ` (replaces the ${a.overrides} one)` : ""}${a.missing.length ? ` — not on this branch: ${a.missing.join(", ")} missing` : ""}`);
					console.log(JSON.stringify(a.spec, null, 2));
				}
				if (!d.apps.length) console.log(d.workspace ? "The workspace has no apps yet." : "No apps.");
			});
		}
		if (sub === "set") {
			if (!repo || !file) fail("usage: yard app config set <repo> <file.json>");
			let parsed;
			try {
				parsed = JSON.parse(readFileSync(file, "utf8"));
			} catch (err) {
				fail(`cannot read ${file}: ${err.message}`);
			}
			const list = Array.isArray(parsed?.apps) ? parsed.apps : [parsed];
			const saved = [];
			for (const entry of list) {
				if (!entry?.name || !entry?.spec) fail('each app is { "name": "web", "spec": { "kind": "service", … } }');
				const result = await ask({ op: "apps.config.set", ...scoped, repo, name: entry.name, spec: entry.spec });
				if (!result.ok) done(result, () => {});
				saved.push(`${repo}/${entry.name}`);
			}
			done({ ok: true, data: { saved } }, (d) => console.log(`Saved ${d.saved.join(", ")} in this project. A person can Promote to workspace in the Apps tab.`));
		}
		fail("usage: yard app config show [<repo>] | set <repo> <file.json>");
	}
	if (command === "ticket") {
		if (!target) fail("usage: yard app ticket <url>");
		done(await ask({ op: "apps.ticket", ...scoped, url: target }), (d) => console.log(`x-yard-ticket: ${d.ticket}`));
	}
	fail("usage: yard app list | start | stop | restart | reset | logs | links | db | config | ticket");
}

/** Some lines of a file in a checkout of the task directory, numbered; null when it is not there. At most 80 lines. */
function excerptOf(path: string, lines: { from: number; to?: number }): string | null {
	try {
		const all = readFileSync(path, "utf8").split("\n");
		const to = Math.min(lines.to ?? lines.from, lines.from + 79, all.length);
		if (lines.from < 1 || lines.from > all.length) return null;
		return all
			.slice(lines.from - 1, to)
			.map((line, i) => `${String(lines.from + i).padStart(5)}  ${line}`)
			.join("\n");
	} catch {
		return null;
	}
}

/** The task directory: the project's own directory this command runs in (or under), else where it runs. */
function taskDir(): string {
	const name = process.env.YARD_CONTAINER;
	let dir = resolve(process.cwd());
	for (;;) {
		if (name && basename(dir) === name) return dir;
		const up = dirname(dir);
		if (up === dir) return process.cwd();
		dir = up;
	}
}

/** The HEAD of each worktree in the task directory, `{ "<repo>": "<sha>" }`: what was verified. */
function commits(): Record<string, string> {
	const root = taskDir();
	const out: Record<string, string> = {};
	let entries: string[] = [];
	try {
		entries = readdirSync(root);
	} catch {
		return out;
	}
	for (const name of entries.sort()) {
		if (name.startsWith(".") || !existsSync(join(root, name, ".git"))) continue;
		const res = Bun.spawnSync(["git", "-C", join(root, name), "rev-parse", "HEAD"], { stdout: "pipe", stderr: "pipe" });
		const sha = res.stdout.toString().trim();
		if (res.exitCode === 0 && /^[0-9a-f]{7,64}$/.test(sha)) out[name] = sha;
	}
	return out;
}

const short = (shas: Record<string, string> | null | undefined) => Object.entries(shas ?? {}).map(([repo, sha]) => `${repo}@${sha.slice(0, 7)}`).join(" ");

if (group === "preview" || group === "previews") {
	const scoped = project ? { project } : {};
	if (command === "publish" || command === "unpublish") {
		const target = Number.parseInt(positional[2] ?? "", 10);
		if (!(target > 0 && target < 65536)) fail(`usage: yard preview ${command} <port>`);
		if (command === "unpublish") done(await ask({ op: "previews.unpublish", ...scoped, port: target }), () => console.log(`Port ${target} is not published any more.`));
		const until = flag("--until");
		if (until && !["process", "box", "manual"].includes(until)) fail("usage: --until process|box|manual");
		done(
			await ask({ op: "previews.publish", ...scoped, port: target, ...(own.includes("--public") ? { visibility: "public" } : {}), ...(flag("--label") ? { label: flag("--label") } : {}), ...(flag("--domain") ? { domain: flag("--domain") } : {}), ...(until ? { until } : {}) }),
			(d) => console.log(`${d.published.url} (${d.published.visibility === "public" ? "anyone can open it" : "people of this workspace, signed in"})`),
		);
	}
	const port = command && command !== "list" ? Number.parseInt(command, 10) : null;
	if (command && command !== "list" && !(port && port > 0 && port < 65536)) fail("usage: yard preview [<port>]");
	done(await ask({ op: "previews.list", ...scoped }), (d) => {
		if (!d.enabled) console.log("! Previews are not set up on this Yard (PREVIEW_URL on the API): the ports are listed, but they do not open.");
		if (!d.running) return console.log("This project's box is not running.");
		if (port) {
			const found = d.ports.find((p) => p.port === port);
			if (!found) fail(`Nothing listens on port ${port} in this box (yard preview lists what does).`);
			return console.log(found.url || `port ${port} (no address: previews are not set up)`);
		}
		if (!d.ports.length) return console.log("Nothing listens in this box yet. Start a server (bun run dev, python3 -m http.server 4173) and ask again.");
		table([["PORT", "ADDRESS", "PROCESS", "URL"], ...d.ports.map((p) => [String(p.port), p.address, p.command.length > 60 ? `${p.command.slice(0, 59)}…` : p.command || "-", p.url || "-"])]);
	});
}

if (group === "context") {
	const scoped = project ? { project } : {};
	type Entry = { key: string; kind: string; title: string; via?: string; files: string[]; about?: string };
	/** Each thing with its files, what it depends on indented under what pulled it in. */
	const print = (entries: Entry[]) => {
		const keys = new Set(entries.map((e) => e.key));
		const tell = (entry: Entry, depth: number) => {
			console.log(`${"  ".repeat(depth)}- ${entry.kind} “${entry.title}”${entry.files.length ? ` — ${entry.files.join(", ")}` : ""}${entry.about ? `; ${entry.about}` : ""}`);
			for (const child of entries.filter((e) => e.via === entry.key)) tell(child, depth + 1);
		};
		for (const entry of entries.filter((e) => !e.via || !keys.has(e.via))) tell(entry, 0);
	};
	if ((command ?? "show") === "show" || command === "list") {
		done(await ask({ op: "context.show", ...scoped }), (d: { entries: Entry[] }) => {
			if (!d.entries.length) return console.log("This project was given no context yet (yard context add <path> brings in a doc, a note or a prototype).");
			print(d.entries);
		});
	}
	if (command === "add") {
		const paths = positional.slice(2);
		if (!paths.length) fail("usage: yard context add <path>…  (a file of the workspace home: a doc's file as .yard/docs.json lists it, canvas/<note>.md, prototypes/<slug>/…, uploads/…)");
		done(await ask({ op: "context.add", ...scoped, paths }), (d: { copied: number; added: Entry[] }) => {
			if (!d.added.length) return console.log("Nothing new: that is in this project's context already (yard context show).");
			console.log(`Added to this project, with what it depends on${d.copied ? ` (${d.copied} ${d.copied === 1 ? "block" : "blocks"} on its canvas)` : ""}:`);
			print(d.added);
		});
	}
	fail("usage: yard context [show] | add <path>…");
}

if (group === "criteria" || group === "criterion") {
	const scoped = project ? { project } : {};
	const index = (value: string | undefined, usage: string) => {
		const n = Number.parseInt(value ?? "", 10);
		if (!Number.isInteger(n) || n < 1 || String(n) !== value) fail(`usage: ${usage}  (yard criteria lists the numbers)`);
		return n;
	};
	if ((command ?? "list") === "list") {
		done(await ask({ op: "criteria.list", ...scoped }), (d) => {
			if (!d.items.length) return console.log("spec.md has no acceptance criteria (- [ ] items).");
			// Priority, area and tags once the spec uses them: `(must · Behaviour · #e2e)`.
			const meta = (item: (typeof d.items)[number]) => {
				const parts = [...(d.marked ? [item.priority] : []), ...(item.area ? [item.area] : []), ...(item.tags ?? []).map((tag: string) => `#${tag}`)];
				return parts.length ? `  (${parts.join(" · ")})` : "";
			};
			for (const item of d.items) {
				console.log(`${String(item.index).padStart(3)}. [${item.ticked ? "x" : " "}] ${item.text}${item.ticked && item.commits ? `  (${short(item.commits)})` : ""}${meta(item)}`);
				if (!item.ticked && item.reason) console.log(`       Open: ${item.reason}`);
			}
			const mustOpen = d.marked ? d.items.filter((item: (typeof d.items)[number]) => !item.ticked && item.priority === "must").length : 0;
			console.log(`\n${d.done}/${d.total} ticked${d.total > d.done ? ` · ${d.total - d.done} open` : ""}${mustOpen ? ` · ${mustOpen} ${mustOpen === 1 ? "must-have" : "must-haves"} open (only these hold up the merge)` : ""}`);
			if (d.lastCheck) console.log(`Last check: ${d.lastCheck.command} · ${d.lastCheck.ok ? "passed" : `failed (exit ${d.lastCheck.exitCode})`} · ${ago(d.lastCheck.at)}${Object.keys(d.lastCheck.commits).length ? ` · ${short(d.lastCheck.commits)}` : ""}`);
		});
	}
	if (command === "tick") {
		const n = index(target, 'yard criteria tick <n> [--note "<how it was verified>"]');
		const note = flag("--note");
		const at = commits();
		done(await ask({ op: "criteria.tick", ...scoped, index: n, ...(note ? { note } : {}), commits: at }), (d) => console.log(`Ticked ${d.index}. ${d.text}${Object.keys(at).length ? ` (${short(at)})` : ""} · ${d.done}/${d.total} ticked`));
	}
	if (command === "open" || command === "untick") {
		const n = index(target, 'yard criteria open <n> "<reason>"');
		const reason = positional[3];
		if (!reason?.trim()) fail('usage: yard criteria open <n> "<reason>"  (say why it is open)');
		done(await ask({ op: "criteria.untick", ...scoped, index: n, reason }), (d) => console.log(`Open: ${d.index}. ${d.text} · ${d.done}/${d.total} ticked`));
	}
	fail('usage: yard criteria | tick <n> [--note "…"] | open <n> "<reason>"');
}

/** "Iteration 7 · project-finished · running: Foundation finished". */
function iterationText(i: { index: number; reason: string; detail: string | null; running: boolean; outcome: string | null; summary: string | null }): string {
	return `Iteration ${i.index} · ${i.reason} · ${i.running ? "running" : (i.outcome ?? "ended")}${i.detail ? `: ${i.detail}` : ""}${i.summary && !i.running ? ` → ${i.summary}` : ""}`;
}

if (group === "goal") {
	const goal = flag("--goal");
	const scoped = goal ? { goal } : {};
	const usage = 'usage: yard goal show | iteration | project add "<title>" --plan <file> | section "<heading>" | update --health <h> --text "<text>" | repo <repo> [--branch <b>] | met';
	if ((command ?? "show") === "show") {
		done(await ask({ op: "goal.show", ...scoped }), (d) => {
			console.log(`${d.title} (${d.slug}) · ${d.state} · ${d.autonomy === "ask" ? "Ask me" : "Autopilot"}`);
			console.log(`Always asks: ${d.alwaysAsk.join(", ") || "nothing"}`);
			console.log(`Repositories: ${d.repos.join(", ") || "none yet"}`);
			if (d.decisions) console.log(`Decisions: ${d.decisions.decided} of ${d.decisions.total - d.decisions.limits.length} decided · ${d.decisions.open} open${d.decisions.limits.length ? `\nLimits: ${d.decisions.limits.join("; ")}` : ""}`);
			if (d.health) console.log(`Health: ${d.health}`);
			for (const p of d.projects) console.log(`  ${p.title} · project ${p.project} · ${p.column}${p.reason ? ` (${p.reason})` : ""} · ${p.status} · ${p.criteria} criteria`);
			if (d.waitingFor) console.log(`Waits for: ${d.waitingFor}`);
			if (d.iterations?.length) console.log("Iterations, newest first:");
			for (const i of d.iterations ?? []) console.log(`  ${iterationText(i)}`);
		});
	}
	if (command === "iteration") {
		done(await ask({ op: "goal.iteration", ...scoped }), (d) => {
			console.log(d.iteration ? iterationText(d.iteration) : "No iteration yet.");
			if (d.waitingFor) console.log(`Waits for: ${d.waitingFor}`);
			if (d.stalls) console.log(`Iterations in a row that changed nothing: ${d.stalls} of 3`);
		});
	}
	if (command === "project") {
		const title = positional[3];
		const file = flag("--plan");
		if (target !== "add" || !title?.trim() || !file) fail('usage: yard goal project add "<title>" --plan <file>');
		let plan = "";
		try {
			plan = file === "-" ? await new Response(Bun.stdin.stream()).text() : readFileSync(resolve(file), "utf8");
		} catch (err: any) {
			fail(`cannot read ${file}: ${err.message ?? err}`);
		}
		done(await ask({ op: "goal.project.add", ...scoped, title, plan }), (d) => console.log(`The project ${d.project} (“${d.title}”) is on the board, with its plan.`));
	}
	if (command === "met") done(await ask({ op: "goal.met", ...scoped }), () => console.log("The goal is met."));
	if (command === "section") {
		if (!target?.trim()) fail('usage: yard goal section "<heading>"');
		done(await ask({ op: "goal.section", ...scoped, heading: target }), () => console.log(`Recorded: the section ${target} was added from the person's message.`));
	}
	if (command === "update") {
		const health = flag("--health");
		let text = flag("--text");
		if (!health || !["on-track", "at-risk", "off-track"].includes(health) || !text) fail('usage: yard goal update --health <on-track|at-risk|off-track> --text "<text>"|-');
		if (text === "-") text = await new Response(Bun.stdin.stream()).text();
		done(await ask({ op: "goal.update", ...scoped, health, text }), (d) => console.log(`Health: ${d.health}.`));
	}
	if (command === "repo") {
		if (!target) fail("usage: yard goal repo <repo> [--branch <branch>]");
		const branch = flag("--branch");
		done(await ask({ op: "goal.repo", ...scoped, repo: target, ...(branch ? { branch } : {}) }), () => console.log(`The goal builds in ${target}${branch ? ` (${branch})` : ""}.`));
	}
	fail(usage);
}

if (group === "spec") {
	const scoped = project ? { project } : {};
	const usage = "usage: yard spec status [done | draft]";
	if (command !== "status") fail(usage);
	const STAGES = { creating: "Setting up", draft: "Draft", ready: "Working", done: "Done" };
	if (!target) {
		done(await ask({ op: "spec.status", ...scoped }), (d) => {
			const criteria = d.criteria.total ? ` · ${d.criteria.done}/${d.criteria.total} criteria ticked${d.criteria.open && d.criteria.accepted ? " (accepted as is)" : ""}` : " · no criteria";
			console.log(`${STAGES[d.status] ?? d.status}${criteria}${d.pending === "done" ? " (done when this turn ends)" : d.pending === "draft" ? " (a draft again when this turn ends)" : ""}`);
		});
	}
	if ((target !== "done" && target !== "draft") || positional.length > 3) fail(`${usage}  (Work starts a project in Yard)`);
	if (target === "draft") {
		done(await ask({ op: "spec.setStatus", ...scoped, status: "draft" }), (d) => {
			if (d.already) console.log("The project is already a draft.");
			else console.log("The project is a draft again when this turn ends: a person reviews the plan and presses Start work.");
		});
	}
	done(await ask({ op: "spec.setStatus", ...scoped, status: "done" }), (d) => {
		if (d.already) console.log("The project is already done.");
		else if (d.pending === "done") console.log("The project is marked done when this turn ends.");
		else console.log("Marked done.");
	});
}

if (group === "check") {
	const argv = dashes > -1 ? args.slice(dashes + 1) : [];
	if (!argv.length) fail("usage: yard check -- <command…>   (e.g. yard check -- bun run check)");
	const command = argv.join(" ");
	const at = commits();
	const started = Date.now();
	/** The last ~4 kB of what it printed, both streams in the order they came. */
	let tail = "";
	const keep = (chunk: Uint8Array) => {
		tail = (tail + new TextDecoder().decode(chunk)).slice(-4096);
	};
	// One argument is a shell line ("bun run check && bun test"); several are the command and its arguments.
	const proc = Bun.spawn(argv.length === 1 ? ["sh", "-c", argv[0]!] : argv, { stdin: "inherit", stdout: "pipe", stderr: "pipe" });
	const pump = async (stream: ReadableStream<Uint8Array>, to: NodeJS.WriteStream) => {
		for await (const chunk of stream) {
			to.write(chunk);
			keep(chunk);
		}
	};
	await Promise.all([pump(proc.stdout, process.stdout), pump(proc.stderr, process.stderr)]);
	const exitCode = await proc.exited;
	const durationMs = Date.now() - started;
	const result = await ask({ op: "checks.record", ...(project ? { project } : {}), command: command.slice(0, 2000), exitCode, durationMs, outputTail: tail, commits: at }, 30_000, true).catch(() => null);
	const kept = result?.ok ? "" : ` (not recorded in Yard${result?.error ? `: ${result.error}` : ""})`;
	console.error(`yard check: ${command} · ${exitCode === 0 ? "passed" : `failed (exit ${exitCode})`} · ${(durationMs / 1000).toFixed(1)} s${Object.keys(at).length ? ` · ${short(at)}` : ""}${kept}`);
	process.exit(exitCode);
}

if (group === "tests" || group === "test") {
	const scoped = project ? { project } : {};
	const short = (sha) => (sha ? sha.slice(0, 7) : "?");
	const failureText = (f) => `${f.file ? `${f.file} › ` : ""}${f.kind === "type" ? f.name.replace(/^(TS\d+):/, "$1: ") : f.name.replaceAll(" > ", " › ")}`;
	const age = (b) => ago(b.finishedAt ?? b.startedAt).replace(/ ago$/, " old").replace("just now", "just taken");
	const noResult = (perCommand) => perCommand.filter((c) => !c.ok);
	/** Asks, then follows the job until it is done (a suite can run for many minutes). */
	const follow = async (request, label) => {
		let result = await ask(request, 60_000);
		const until = Date.now() + 30 * 60_000;
		if (result.ok && result.data?.pending && !json) console.error(`${label}…`);
		// How far each test command is ("unit: 42 of 118, 2 failed, 6 min"), said again whenever it moved on.
		let said = "";
		const progress = () => {
			const lines = result.ok && result.data?.pending ? (result.data.progress ?? []) : [];
			if (json || !lines.length || lines.join("\n") === said) return;
			said = lines.join("\n");
			for (const line of lines) console.error(`  ${line}`);
		};
		while (result.ok && result.data?.pending) {
			progress();
			if (Date.now() > until) fail(`${label} is still running after 30 min; run the command again later.`);
			await Bun.sleep(3_000);
			result = await ask({ ...request, job: result.data.job }, 60_000);
		}
		return result;
	};
	const [, , sub, repo, file] = positional;
	if (command === "config") {
		if ((sub ?? "show") === "show") {
			if (!repo) fail("usage: yard tests config show <repo>");
			done(await ask({ op: "tests.config.show", ...scoped, repo }), (d) => {
				if (!d.config) return console.log(`Yard has no test config for ${d.repo}, so it has no baseline. Set one: yard tests config set ${d.repo} <file.json>`);
				console.log(JSON.stringify({ setup: d.config.setup, commands: d.config.commands }, null, 2));
				if (d.baseline) console.log(`Baseline: ${d.baseline.branch}@${short(d.baseline.sha)} ${d.baseline.status}${d.baseline.stale ? " (stale)" : ""}, ${age(d.baseline)}`);
			});
		}
		if (sub === "set") {
			if (!repo || !file) fail("usage: yard tests config set <repo> <file.json>   (format: bun-test | playwright | tsc | junit)");
			let config;
			try {
				config = JSON.parse(readFileSync(file, "utf8"));
			} catch (err) {
				fail(`cannot read ${file}: ${err.message}`);
			}
			done(await ask({ op: "tests.config.set", ...scoped, repo, config: { setup: config.setup ?? null, commands: config.commands } }), (d) => console.log(`Saved the test config of ${d.repo}: ${d.commands.map((c) => `${c.name} (${c.format})`).join(", ")}.`));
		}
		fail("usage: yard tests config show <repo> | set <repo> <file.json>");
	}
	if (command === "baseline") {
		if (!target) fail("usage: yard tests baseline <repo>");
		const result = await follow({ op: "tests.baseline", ...scoped, repo: target }, `Taking the baseline of ${target}`);
		const failed = result.ok && result.data.baseline.status !== "ready";
		if (json) done(failed ? { ...result, ok: false } : result, () => {});
		done(result, (d) => {
			const b = d.baseline;
			if (b.status !== "ready") {
				console.log(`${target} · ${b.branch}@${short(b.sha)}: no baseline — ${b.error ?? b.status}`);
				process.exit(1);
			}
			const per = b.perCommand.map((c) => `${c.name} ${c.count}`).join(", ");
			console.log(`${target} · ${b.branch}@${short(b.sha)}: ${b.failures.length} failing (${per})`);
			for (const f of b.failures.slice(0, 50)) console.log(`  ${failureText(f)}`);
			if (b.failures.length > 50) console.log(`  … and ${b.failures.length - 50} more`);
		});
	}
	if (command === "compare") {
		if (!target) fail('usage: yard tests compare <repo> [--cached] [--for "<criterion>"]');
		const criterion = flag("--for");
		const result = await follow({ op: "tests.compare", ...scoped, repo: target, ...(args.includes("--cached") ? { cached: true } : {}), ...(criterion ? { criterion } : {}) }, `Running the tests of ${target}`);
		const bad = result.ok ? result.data.new.length > 0 || noResult(result.data.perCommand).length > 0 : true;
		if (json) {
			console.log(JSON.stringify(result));
			process.exit(bad ? 1 : 0);
		}
		if (!result.ok) fail(result.error ?? result.code ?? "refused");
		const d = result.data;
		const b = d.baseline;
		if (d.refreshedBaseline) console.log(`(The baseline at ${short(b.sha)} was missing or stale, so it was taken first.)`);
		console.log(`${target} · base ${b.branch}@${short(b.sha)} (baseline ${age(b)}, ${b.failures.length} failing)`);
		const section = (label, list, max = 30) => {
			const head = `${label} (${list.length})`;
			if (!list.length) return console.log(head);
			const pad = 25;
			console.log(`${`${head}:`.padEnd(pad)}${failureText(list[0])}`);
			for (const f of list.slice(1, max)) console.log(`${" ".repeat(pad)}${failureText(f)}`);
			if (list.length > max) console.log(`${" ".repeat(pad)}… and ${list.length - max} more`);
		};
		section("New failures", d.new);
		section("Also fail on main", d.alsoOnBase, 15);
		section("Fixed vs. main", d.fixed, 15);
		for (const c of noResult(d.perCommand)) console.log(`! ${c.name}: no result — ${c.why ?? "its output could not be read"}`);
		if (d.dirty) console.log("(Run with uncommitted changes in the checkout.)");
		if (d.criterion === "blocked") console.log(`Criterion: blocked by base branch. Leave it unticked with "Open: blocked by base branch"; Yard re-checks it when ${b.branch} moves.`);
		else if (d.criterion === "clear") console.log("Criterion: no failures left. Tick it.");
		else if (d.criterion === "failing") console.log("Criterion: not blocked by the base branch — fix the new failures (or the commands with no result) first.");
		process.exit(bad ? 1 : 0);
	}
	if (command === "base") {
		const usage = 'usage: yard tests base <repo> [--setup "<install command>"] [-- <command…>]';
		if (!target) fail(usage);
		const run = dashes > -1 ? args.slice(dashes + 1).join(" ") : "";
		const setup = flag("--setup");
		const result = await follow({ op: "tests.base", ...scoped, repo: target, ...(run ? { command: run } : {}), ...(setup ? { setup } : {}) }, `Running it on the base branch of ${target}`);
		const b = result.ok ? result.data.run.base : null;
		const bad = !b || b.state !== "checked" || b.new.length > 0;
		if (json) {
			console.log(JSON.stringify(result));
			process.exit(bad ? 1 : 0);
		}
		if (!result.ok) fail(result.error ?? result.code ?? "refused");
		const r = result.data.run;
		console.log(`${target} · ran \`${r.command}\`${r.dir ? ` in ${r.dir}` : ""} on ${b.branch}@${short(b.sha)} (here: ${r.failed} failed, ${ago(r.endedAt ?? r.startedAt)})`);
		if (b.state !== "checked") {
			console.log(`No result on ${b.branch}: ${b.why ?? "its output could not be read"}. Nothing is known about which failures are the base's.`);
			process.exit(1);
		}
		const section = (label, list, max = 30) => {
			const head = `${label} (${list.length})`;
			if (!list.length) return console.log(head);
			const pad = 25;
			console.log(`${`${head}:`.padEnd(pad)}${failureText(list[0])}`);
			for (const f of list.slice(1, max)) console.log(`${" ".repeat(pad)}${failureText(f)}`);
			if (list.length > max) console.log(`${" ".repeat(pad)}… and ${list.length - max} more`);
		};
		section("New failures", b.new);
		section(`Also fail on ${b.branch}`, b.alsoOnBase);
		if (b.why) console.log(`(${b.why})`);
		process.exit(bad ? 1 : 0);
	}
	fail('usage: yard tests config show|set | baseline <repo> | compare <repo> [--cached] [--for "<criterion>"] | base <repo> [--setup "<install>"] [-- <command…>]');
}

/** Reads a JSON file an agent wrote (`yard flow create <file.json>`). */
const jsonFile = (file: string | undefined, usage: string) => {
	if (!file) fail(usage);
	try {
		return JSON.parse(readFileSync(file, "utf8"));
	} catch (err) {
		fail(`cannot read ${file}: ${err.message}`);
	}
};

/** Asks, then follows a `pending` answer until it is done (a flow run or a question can outlast one call). */
const followJob = async (request, label: string) => {
	let result = await ask(request, 60_000);
	const until = Date.now() + 20 * 60_000;
	if (result.ok && result.data?.pending && !json) console.error(`${label}…`);
	while (result.ok && result.data?.pending) {
		if (Date.now() > until) fail(`${label} is still running after 20 min; look at it in Yard.`);
		await Bun.sleep(2_000);
		result = await ask({ ...request, job: result.data.job }, 60_000);
	}
	return result;
};

const ms = (n) => (n == null ? "" : n < 1000 ? `${n} ms` : `${(n / 1000).toFixed(1)} s`);

/** One step of a run, and when it did not pass, everything that says why. */
function printStep(s) {
	const head = `${String(s.index + 1).padStart(2)}. ${s.status.toUpperCase().padEnd(8)} ${s.method} ${s.url}${s.statusCode ? ` → ${s.statusCode}` : ""}${s.responseTimeMs != null ? ` (${ms(s.responseTimeMs)})` : ""}${s.name ? `  ${s.name}` : ""}`;
	console.log(head);
	if (s.status === "passed" || s.status === "skipped") {
		if (s.skipReason) console.log(`      skipped: ${s.skipReason}${s.logOutput?.[0] ? ` — ${s.logOutput[0]}` : ""}`);
		return;
	}
	if (s.error) console.log(`      error: ${s.error}${s.failureSource === "runner" ? " (the computer's own network)" : ""}`);
	for (const a of s.assertionResults ?? []) {
		if (a.passed) continue;
		console.log(`      assertion ${a.type}${a.target ? ` ${a.target}` : ""}: expected ${JSON.stringify(a.expected)}, got ${JSON.stringify(a.actual)}`);
	}
	for (const line of s.logOutput ?? []) console.log(`      log: ${line}`);
	if (s.responseBody) console.log(`      body: ${s.responseBody.slice(0, 1200).replace(/\n/g, "\n            ")}${s.responseBody.length > 1200 ? " …" : ""}`);
}

/** `--source <repo>:<path>`, as many as given: the files a monitor was written from. */
const sourceRefs = () =>
	flags("--source").map((ref) => {
		const at = ref.indexOf(":");
		if (at < 1 || at === ref.length - 1) fail(`--source ${ref}: write it as <repo>:<path>, e.g. --source api:src/routes/checkout.ts (yard repo list shows the repositories)`);
		return { repo: ref.slice(0, at), path: ref.slice(at + 1).replace(/^\.?\/+/, "") };
	});
/** `--draft` and `--source` for the commands that make a monitor. */
const draftOptions = () => ({ ...(own.includes("--draft") ? { draft: true } : {}), ...(sourceRefs().length ? { sources: sourceRefs() } : {}) });
const toldNote = (d) => (d.note ? `\n${d.note}` : "");

if (group === "flow" || group === "flows") {
	if ((command ?? "list") === "list") {
		done(await ask({ op: "monitors.flows.list" }), (d) => {
			if (!d.flows.length) return console.log("No flows yet: yard flow create <file.json>");
			table([["ID", "NAME", "HEALTH", "SCHEDULE", "STEPS", "LAST RUN"], ...d.flows.map((f) => [f.id, f.name, f.liveAt === null ? "draft" : f.health, f.active && f.schedule ? f.schedule : "on demand", String(f.stepCount), f.lastRun ? `${f.lastRun.status} · ${ago(f.lastRun.startedAt)}` : "never"])]);
		});
	}
	if (command === "show") {
		if (!target) fail("usage: yard flow show <flw_…>");
		done(await ask({ op: "monitors.flows.show", id: target }), (d) => {
			const f = d.flow;
			console.log(`${f.name} (${f.id}) · ${f.liveAt === null ? `draft${f.missing?.length ? `, needs ${f.missing.join(", ")}` : ", ready"}` : f.health} · ${f.active && f.schedule ? `every ${f.schedule} (${f.timezone})` : "on demand"}${f.environmentId ? ` · environment ${f.environmentId}` : ""}`);
			console.log(d.url);
			f.steps.forEach((s, i) => console.log(`${String(i + 1).padStart(2)}. ${s.method} ${s.url}${s.name ? `  ${s.name}` : ""}${s.assertions.length ? `  [${s.assertions.length} assertion${s.assertions.length === 1 ? "" : "s"}]` : ""}`));
			if (d.lastRun) {
				console.log(`\nLast run ${d.lastRun.id}: ${d.lastRun.status}${d.lastRun.reason ? ` (${d.lastRun.reason})` : ""} · ${ago(d.lastRun.startedAt)}`);
				for (const s of d.lastRun.steps) printStep(s);
			}
		});
	}
	if (command === "create") {
		const body = jsonFile(target, "usage: yard flow create <file.json> [--draft] [--source <repo>:<path>]…");
		done(await ask({ op: "monitors.flows.create", flow: body, ...draftOptions() }), (d) => {
			const steps = `${d.flow.steps.length} step${d.flow.steps.length === 1 ? "" : "s"}`;
			if (!d.draft) return console.log(`Created ${d.flow.name} (${d.flow.id}) with ${steps}.\n${d.url}\nRun it: yard flow run ${d.flow.id}\nPut it on the canvas: yard-canvas monitor ${d.flow.id}${toldNote(d)}`);
			console.log(`Drafted ${d.flow.name} (${d.flow.id}) with ${steps}: ${d.where}.\n${d.url}\n${d.flow.missing.length ? `It needs a value for ${d.flow.missing.join(", ")} before it can run or be turned on: a person gives them.` : `Try it: yard flow run ${d.flow.id}`}${toldNote(d)}`);
		});
	}
	if (command === "update") {
		const patch = jsonFile(positional[3], "usage: yard flow update <flw_…> <file.json>");
		if (!target) fail("usage: yard flow update <flw_…> <file.json>");
		done(await ask({ op: "monitors.flows.update", id: target, patch, ...(sourceRefs().length ? { sources: sourceRefs() } : {}) }), (d) => console.log(`Updated ${d.flow.name} (${d.flow.id}).${toldNote(d)}`));
	}
	if (command === "run") {
		if (!target) fail("usage: yard flow run <flw_…> [--env <name>]");
		const env = flag("--env");
		const result = await followJob({ op: "monitors.flows.run", id: target, ...(env ? { environment: env } : {}) }, "Running the flow");
		if (json) {
			console.log(JSON.stringify(result));
			process.exit(result.ok && result.data.run?.status === "passed" ? 0 : 1);
		}
		if (!result.ok) fail(result.error ?? result.code ?? "refused");
		const run = result.data.run;
		if (!run) fail("the run was already started elsewhere");
		console.log(`Run ${run.id}: ${run.status.toUpperCase()}${run.reason ? ` (${run.reason})` : ""} · ${ms(run.durationMs)}`);
		for (const s of run.steps) printStep(s);
		if (run.status === "inconclusive") console.log("Inconclusive: the computer could not reach the target or is offline; this says nothing about the target.");
		process.exit(run.status === "passed" ? 0 : 1);
	}
	if (command === "runs") {
		if (!target) fail("usage: yard flow runs <flw_…>");
		done(await ask({ op: "monitors.flows.runs", id: target, limit: Number(flag("--limit") ?? 20) }), (d) => {
			if (!d.runs.length) return console.log("No runs yet.");
			table([["RUN", "STATUS", "BY", "TOOK", "WHEN"], ...d.runs.map((r) => [r.id, `${r.status}${r.failedStep != null ? ` at step ${r.failedStep + 1}` : ""}${r.reason ? ` (${r.reason})` : ""}`, r.triggeredBy, ms(r.durationMs), ago(r.startedAt)])]);
		});
	}
	fail("usage: yard flow list | show <id> | create <file.json> [--draft] [--source <repo>:<path>]… | update <id> <file.json> [--source <repo>:<path>]… | run <id> [--env <name>] | runs <id>");
}

if (group === "action" || group === "actions") {
	const name = target;
	const usage = 'usage: yard action list | show <name> | run <name> [--param k=v]… [--file k=<path>]… [--no-wait] | status <acr_…> | create "<title>" [--from <dir>] [--kind workflow] [--describe "<text>"] | edit <name> [<dir>] | propose <name> [<dir>] --summary "<what changed>" [--branch <name>] [--from-run <acr_…>] | secret <NAME> [--action <name>] | tool <name> <install.sh> [--version <v>] [--source "<where from>"]';
	const abs = (p) => resolve(process.cwd(), p);
	/** `k=v` pairs of a repeated flag. */
	const pairs = (flagName) =>
		flags(flagName).map((pair) => {
			const at = pair.indexOf("=");
			if (at < 1) fail(`${flagName} ${pair}: write it as <name>=<value>`);
			return [pair.slice(0, at), pair.slice(at + 1)];
		});
	const printRun = (d) => {
		const r = d.run;
		const state = r.status === "waiting" ? `WAITING for ${r.waitingLabel ?? (r.waitingFor === "approval" ? "an approval" : "a person")}` : r.status.toUpperCase();
		console.log(`Run ${r.number} (${r.id}): ${state}${r.error ? ` · ${r.error}` : ""}\n${d.url}`);
		for (const s of r.steps) console.log(`  ${s.status === "passed" ? "✓" : s.status === "failed" ? "✗" : s.status === "waiting" ? "…" : "·"} ${s.name}${s.durationMs != null ? ` · ${ms(s.durationMs)}` : ""}${s.summary ? ` · ${s.summary}` : ""}`);
		if (r.outputs.length) {
			console.log("Files it made:");
			for (const f of r.outputs) console.log(`  ~/${f.path}  (${f.bytes} bytes)`);
		}
		if (d.failedLog) console.log(`\nEnd of the failing step's log:\n${d.failedLog}`);
		if (r.status === "waiting" && r.waitingFor === "approval") console.log("\nIt waits for a person to approve it in Yard; you cannot approve it. Check again later: yard action status " + r.id);
	};
	if ((command ?? "list") === "list") {
		done(await ask({ op: "actions.list" }), (d) => {
			if (!d.tools.length && !d.all?.length) return console.log('No actions you may call here. In the workspace\'s chats: yard action create "<title>"');
			if (d.tools.length) {
				console.log("Actions you may call as tools (yard action run <name> …):");
				for (const t of d.tools) {
					console.log(`  ${t.name}(${t.params.map((p) => `${p.name}${p.required ? "" : "?"}: ${p.type}${p.options ? ` [${p.options.join("|")}]` : ""}`).join(", ")})${t.returns.length ? ` → ${t.returns.join(", ")}` : ""}`);
					console.log(`    ${t.description}${t.scriptOnly ? "" : " · has an agent step"}${t.approvals ? ` · waits for ${t.approvals} approval${t.approvals === 1 ? "" : "s"}` : ""}`);
				}
			}
			if (d.all?.length) {
				console.log("\nAll actions of the workspace (~/actions/<slug>/):");
				table([["SLUG", "TITLE", "KIND", "VERSION", "STEPS", "TOOL"], ...d.all.map((a) => [a.slug, a.title, a.kind, a.draft ? "draft" : `v${a.version}`, `${a.stepCount}${a.scriptOnly ? "" : " (agent)"}`, a.toolName])]);
			}
		});
	}
	if (command === "show") {
		if (!name) fail(usage);
		done(await ask({ op: "actions.show", name }), (d) => {
			console.log(`${d.action.title} (${d.action.slug}) · ${d.action.draft ? "draft" : `v${d.action.version}`} · tool ${d.action.toolName}${d.callable ? "" : " (not callable from here)"}\n${d.url}\nFiles: ${d.action.folder}`);
			if (d.params.length) {
				console.log("Parameters:");
				for (const p of d.params) console.log(`  ${p.name}${p.required ? "" : "?"}: ${p.type}${p.options ? ` [${p.options.join("|")}]` : ""}  ${p.description}`);
			}
			if (d.manifest) d.manifest.steps.forEach((s, i) => console.log(`${String(i + 1).padStart(2)}. ${s.name} (${s.kind})${s.run ? `: ${s.run}` : ""}`));
		});
	}
	if (command === "run") {
		if (!name) fail(usage);
		const params = Object.fromEntries(pairs("--param"));
		const files = {};
		for (const [k, p] of pairs("--file")) (files[k] ??= []).push(abs(p));
		const version = flag("--version");
		const started = await ask({ op: "actions.run", name, params, files, ...(version ? { version } : {}) });
		if (!started.ok) done(started, () => {});
		if (own.includes("--no-wait")) done(started, (d) => console.log(`Started run ${d.number} (${d.runId}): ${d.status}\n${d.url}\nFollow it: yard action status ${d.runId}`));
		const until = Date.now() + 30 * 60_000;
		for (;;) {
			const res = await ask({ op: "actions.runs.show", id: started.data.runId });
			if (!res.ok) done(res, () => {});
			const r = res.data.run;
			if (["succeeded", "failed", "cancelled", "waiting"].includes(r.status) || Date.now() > until) {
				if (json) done(res, () => {});
				printRun(res.data);
				process.exit(r.status === "succeeded" || r.status === "waiting" ? 0 : 1);
			}
			await new Promise((ok) => setTimeout(ok, 2000));
		}
	}
	if (command === "status") {
		if (!name) fail("usage: yard action status <acr_…>");
		done(await ask({ op: "actions.runs.show", id: name }), printRun);
	}
	if (command === "create") {
		if (!name) fail(usage);
		const from = flag("--from");
		const kind = flag("--kind");
		const describe = flag("--describe");
		done(await ask({ op: "actions.create", title: name, ...(from ? { from: abs(from) } : {}), ...(kind ? { kind } : {}), ...(describe ? { describe } : {}) }), (d) =>
			console.log(`Drafted ${d.slug} on ${d.branch}: a person checks it and saves it.\n${d.url}${d.problems.length ? `\naction.yaml has problems:\n${d.problems.map((p) => `  ${p}`).join("\n")}` : ""}\nChange it: yard action edit ${d.slug}, then yard action propose ${d.slug} --summary "…"`),
		);
	}
	if (command === "edit") {
		if (!name) fail(usage);
		const to = abs(positional[3] ?? name);
		done(await ask({ op: "actions.edit", name, to }), (d) => console.log(`The action's files are in ${to}. Change them, try them (yard action run ${d.slug} --version … after proposing), then: yard action propose ${d.slug} ${positional[3] ?? d.slug} --summary "<what changed>"`));
	}
	if (command === "propose") {
		if (!name) fail(usage);
		const from = abs(positional[3] ?? name);
		const summary = flag("--summary");
		const branch = flag("--branch");
		const fromRun = flag("--from-run");
		done(await ask({ op: "actions.propose", name, from, ...(summary ? { summary } : {}), ...(branch ? { branch } : {}), ...(fromRun ? { fromRun } : {}) }), (d) => {
			const v = d.version;
			console.log(`Proposed on ${v.branch} (${v.commitSha.slice(0, 7)}): ${v.filesChanged.map((f) => `${f.path} +${f.added} −${f.removed}`).join(", ") || "no changes"}\n${d.url}`);
			if (v.problems.length) console.log(`action.yaml has problems (it cannot be applied until fixed):\n${v.problems.map((p) => `  ${p}`).join("\n")}`);
			else console.log(`A person applies it. Try it first: yard action run ${name} --version ${v.id} [--param …]`);
		});
	}
	if (command === "secret") {
		if (!name) fail(usage);
		const forAction = flag("--action");
		done(await ask({ op: "actions.secret.ask", name, ...(forAction ? { action: forAction } : {}) }), (d) => console.log(d.empty ? `Named ${d.name}: a person gives it a value under Actions › Secrets.\n${d.url}` : `${d.name} is already set.`));
	}
	if (command === "tool") {
		const script = positional[3];
		if (!name || !script) fail(usage);
		const version = flag("--version");
		const source = flag("--source");
		done(await ask({ op: "actions.tool.add", name, script: readFileSync(abs(script), "utf8"), ...(version ? { version } : {}), ...(source ? { source } : {}) }), (d) => {
			console.log(d.ok ? `Installed ${name} into the toolbox (~/.yard/toolbox; bin/ is on every step's PATH).` : `The install script failed:`);
			if (d.log) console.log(d.log);
			process.exit(d.ok ? 0 : 1);
		});
	}
	fail(usage);
}

if (group === "cron") {
	if ((command ?? "list") === "list") {
		done(await ask({ op: "monitors.cron.list" }), (d) => {
			if (!d.monitors.length) return console.log("No cron monitors yet: yard cron create <file.json>");
			table([["ID", "NAME", "STATUS", "SCHEDULE", "LAST PING"], ...d.monitors.map((m) => [m.id, m.name, m.liveAt === null ? "draft" : m.status, `${m.schedule} (${m.timezone})`, m.lastPingAt ? ago(m.lastPingAt) : "never"])]);
		});
	}
	if (command === "show") {
		if (!target) fail("usage: yard cron show <cmon_…>");
		done(await ask({ op: "monitors.cron.show", id: target }), (d) => {
			const m = d.monitor;
			console.log(`${m.name} (${m.id}) · ${m.liveAt === null ? "draft" : m.status} · ${m.schedule} (${m.timezone}), grace ${m.graceSeconds} s${m.maxRuntimeSeconds ? `, max runtime ${m.maxRuntimeSeconds} s` : ""}`);
			if (m.pingUrl) console.log(`Ping: curl -fsS -m 10 --retry 3 ${m.pingUrl}   (start: ${m.pingUrl}/start, failure: ${m.pingUrl}/fail)`);
			for (const e of d.executions) console.log(`  ${e.status.padEnd(9)} ${e.startedAt ? ago(e.startedAt) : ""}${e.durationMs != null ? ` · ${ms(e.durationMs)}` : ""}${e.slow ? " · slow" : ""}`);
		});
	}
	if (command === "create") {
		const body = jsonFile(target, "usage: yard cron create <file.json> [--draft] [--source <repo>:<path>]…");
		done(await ask({ op: "monitors.cron.create", monitor: body, ...draftOptions() }), (d) => {
			if (!d.draft) return console.log(`Created ${d.monitor.name} (${d.monitor.id}).\nPing it from the job: curl -fsS -m 10 --retry 3 ${d.monitor.pingUrl}\nPut it on the canvas: yard-canvas monitor ${d.monitor.id}${toldNote(d)}`);
			console.log(`Drafted ${d.monitor.name} (${d.monitor.id}): ${d.where}. It gets its ping URL when it is turned on.${toldNote(d)}`);
		});
	}
	fail("usage: yard cron list | show <id> | create <file.json> [--draft] [--source <repo>:<path>]…");
}

if (group === "env") {
	if ((command ?? "list") === "list") {
		done(await ask({ op: "monitors.env.list" }), (d) => {
			if (!d.environments.length) return console.log("No environments yet: yard env set production HOST https://… --create");
			for (const e of d.environments) {
				console.log(`${e.name}${e.isDefault ? " (default)" : ""} · ${e.id}`);
				for (const v of e.vars) console.log(`  ${v.name} = ${v.secret ? "•••••• (secret)" : v.value}`);
			}
		});
	}
	if (command === "set") {
		const [, , environment, name, value] = positional;
		if (!environment || !name) fail("usage: yard env set <environment> <NAME> [<value>|-] [--secret] [--create [--draft] [--source <repo>:<path>]…]");
		const text = value === undefined ? null : value === "-" ? readFileSync(0, "utf8").replace(/\n$/, "") : value;
		done(await ask({ op: "monitors.env.set", environment, name, value: text, secret: own.includes("--secret"), create: own.includes("--create"), ...draftOptions() }), (d) =>
			console.log(`${d.empty ? `Named ${d.name} in ${d.environment} without a value: a person gives it${d.secret ? " (a secret is never written by an agent)" : ""}` : `Set ${d.name} in ${d.environment}${d.secret ? " (secret: it is never shown again)" : ""}`}.${d.where ? ` ${d.environment} is ${d.where}.` : ""}${toldNote(d)}`),
		);
	}
	fail("usage: yard env list | set <environment> <NAME> [<value>|-] [--secret] [--create [--draft] [--source <repo>:<path>]…]");
}

if (group === "insight" || group === "insights") {
	const VIZ = ["stat", "table", "line", "bar"];
	const viz = flag("--viz");
	if (viz !== undefined && !VIZ.includes(viz)) fail(`--viz is one of ${VIZ.join(", ")}`);
	if ((command ?? "list") === "list") {
		done(await ask({ op: "insights.list" }), (d) => {
			if (!d.sources.length) return console.log("No database is connected. A person connects one on a canvas: Add, then Stat, then Connect a database.");
			table([["ID", "DATABASE", "WHERE", "TABLES"], ...d.sources.map((s) => [s.id, s.name, s.display, String(s.tables.filter((t) => t.visible).length)])]);
			if (!d.stats?.length) return console.log('\nNo stats yet: yard insight add "<question>" puts one in the workspace.');
			console.log("");
			table([["ID", "STAT", "STATE", "TAB", "BLOCK"], ...d.stats.map((c) => [c.id, c.title, c.proposal ? "waits for approval" : c.status === "approved" ? (c.error ? "failed" : "approved") : "being written", c.sheetId ?? "first", c.blockId ?? ""])]);
		});
	}
	if (command === "tables") {
		const source = flag("--source");
		const result = await followJob({ op: "insights.tables", ...(source ? { source } : {}), ...(own.includes("--refresh") ? { refresh: true } : {}) }, "Reading the tables");
		done(result, (d) => {
			console.log(`${d.source.name} (${d.source.display}) · ${d.read ? "read just now" : `read ${ago(d.introspectedAt)}; --refresh reads them again`}`);
			if (!d.tables.length) console.log("No tables an agent may see.");
			for (const t of d.tables) {
				console.log(`\n${t.schema}.${t.name}`);
				for (const c of t.columns) console.log(`  ${c.name} ${c.type}${c.nullable ? "" : " not null"}${c.access === "people" ? "  (only people see its values)" : ""}`);
			}
			if (d.hidden) console.log(`\n${d.hidden} table${d.hidden === 1 ? " is" : "s are"} turned off for agents.`);
		});
	}
	if (command === "add") {
		const question = positional[2];
		if (!question) fail('usage: yard insight add "<question>" [--source <name>] [--viz stat|table|line|bar]');
		const source = flag("--source");
		const result = await followJob({ op: "insights.add", question, ...(source ? { source } : {}), ...(viz ? { viz } : {}) }, "Reading the database's tables");
		done(result, (d) => console.log(`${d.tablesRead !== undefined ? `Read ${d.tablesRead} tables of ${d.source}. ` : ""}Added the stat “${d.card.title}” on ${d.source} (block ${d.blockId}). ${d.note}`));
	}
	if (command === "ask") {
		const given = flag("--sql");
		const title = flag("--title");
		// With a board and a question (the form before stats) there is no query to hand in.
		if (!given || !title) fail('usage: yard insight ask --sql "<query>"|- --title "<title>" [--viz stat|table|line|bar] [--value <col>] [--x <col>] [--y <col>[,<col>…]]   (in a stat\'s own chat; in the workspace\'s chat: yard insight add "<question>")');
		const sqlText = given === "-" ? readFileSync(0, "utf8") : given;
		const mapping = { ...(flag("--x") ? { x: flag("--x") } : {}), ...(flag("--y") ? { y: flag("--y").split(",").map((c) => c.trim()).filter(Boolean) } : {}), ...(flag("--value") ? { value: flag("--value") } : {}) };
		done(await ask({ op: "insights.propose", sql: sqlText, title, ...(viz ? { viz } : {}), mapping }), (d) => console.log(`${d.card.proposal?.title ?? title} (${d.card.proposal?.viz ?? viz ?? ""}) · ${d.card.id}\n${d.note}`));
	}
	fail('usage: yard insight list | tables [--source <name>] [--refresh] | add "<question>" [--source <name>] | ask --sql "<query>" --title "<title>" [--viz …]');
}

if (group === "mod" || group === "mods") {
	const usage =
		'usage: yard mod list | reload | show <mod> | run <action> [--param k=v]… | draft <mod> [<dir>] --summary "<what changed>"\n' +
		"       | add <owner/repo> [--ref <ref>] [--mod <path>]… [--for me|workspace|org] | update <mod> | remove <mod>\n" +
		'       | check <mod> [<dir>] | publish <mod> [--repo owner/name] [--path <folder>] [--version x.y.z] [--changelog "…"] [--yes]';
	const readModDir = (dir: string): Record<string, string> => {
		const files: Record<string, string> = {};
		const walk = (at: string, rel: string) => {
			for (const name of readdirSync(at, { withFileTypes: true })) {
				if (name.name.startsWith(".") || name.name === "node_modules") continue;
				const path = rel ? `${rel}/${name.name}` : name.name;
				if (name.isDirectory()) walk(join(at, name.name), path);
				else if (name.isFile()) files[path] = readFileSync(join(at, name.name), "utf8");
			}
		};
		if (!existsSync(join(dir, "mod.json"))) fail(`${dir} has no mod.json`);
		walk(dir, "");
		return files;
	};
	const printLock = (lock: { entries: { name: string; version: string; repo: string; path: string }[]; written: boolean }) => {
		console.log(lock.written ? ".yard/mods.lock is updated:" : "Not written to .yard/mods.lock (this workspace has no repo):");
		for (const e of lock.entries) console.log(`  ${e.name} ${e.version} · ${e.repo}${e.path ? `/${e.path}` : ""}`);
	};
	if (command === "add") {
		if (!target || !/^[\w.-]+\/[\w.-]+$/.test(target)) fail(usage);
		const forWho = flag("--for") || "me";
		if (!["me", "workspace", "org"].includes(forWho)) fail("--for is me, workspace or org");
		const mods = flags("--mod");
		done(await ask({ op: "mods.add", repo: target, ...(flag("--ref") ? { ref: flag("--ref") } : {}), ...(mods.length ? { mods } : {}), for: forWho }, 120_000), (d) => {
			console.log(d.installed.length ? `Added ${d.installed.join(", ")} (for ${forWho}).` : "Nothing new to add.");
			printLock(d.lock);
		});
	}
	if (command === "update" && target) {
		done(await ask({ op: "mods.update", mod: target }, 120_000), (d) => {
			if (!d.draft) return console.log(`${target} is up to date.`);
			console.log(`Draft ${d.draft.id}: the update to ${target}. A person approves it on the mod's page; it is not live yet.`);
			if (d.conflicts.length) console.log(`  Changed here and upstream (the draft keeps upstream's): ${d.conflicts.join(", ")}`);
		});
	}
	if (command === "remove" && target) {
		done(await ask({ op: "mods.remove", mod: target }), (d) => {
			console.log(`Removed ${d.removed}.`);
			printLock(d.lock);
		});
	}
	if (command === "check" && target) {
		const files = readModDir(resolve(process.cwd(), positional[3] ?? "."));
		done(await ask({ op: "mods.check", mod: target, files }), (d) => {
			console.log(d.problems.length ? `${target}: ${d.problems.length} problem(s); it cannot be published yet.` : `${target} ${d.version ?? ""} passes the checks.`);
			for (const p of d.problems) console.log(`  ✗ ${p.path}: ${p.message}`);
			for (const p of d.warnings) console.log(`  ! ${p.path}: ${p.message}`);
		});
	}
	if (command === "publish" && target) {
		const yes = own.includes("--yes");
		const request = { op: "mods.publish", mod: target, yes, ...(flag("--repo") ? { repo: flag("--repo") } : {}), ...(flag("--path") ? { path: flag("--path") } : {}), ...(flag("--version") ? { version: flag("--version") } : {}), ...(flag("--changelog") ? { changelog: flag("--changelog") } : {}) };
		done(await ask(request, 120_000), (d) => {
			if (d.published) return console.log(`Published ${d.published.tag} · ${d.published.release}`);
			const p = d.plan;
			console.log(`Would publish ${p.tag} to ${d.repo} (${p.bump}).\n${p.changelog}`);
			for (const x of p.problems) console.log(`  ✗ ${x.path}: ${x.message}`);
			for (const x of p.warnings) console.log(`  ! ${x.path}: ${x.message}`);
			console.log(p.problems.length ? "Fix the problems first." : "Run again with --yes to publish.");
		});
	}
	if ((command ?? "list") === "list" || command === "reload") {
		done(await ask({ op: command === "reload" ? "mods.reload" : "mods.list" }), (d) => {
			if (command === "reload") console.log("Read .yard/mods again.");
			if (!d.mods.length) return console.log("No mods are on here.");
			for (const m of d.mods) {
				console.log(`${m.name} (${m.id} ${m.version})${m.kinds.length ? ` · kinds: ${m.kinds.join(", ")}` : ""}`);
				for (const a of m.actions) console.log(`  ${a.name}(${Object.entries(a.params).map(([k, p]) => `${k}${p.required ? "" : "?"}: ${p.type}`).join(", ")})${a.write ? " · asks first" : ""}${a.description ? ` · ${a.description}` : ""}`);
			}
		});
	}
	if (command === "show" && target) {
		done(await ask({ op: "mods.show", mod: target }), (d) => {
			console.log(`${d.id} · ${d.source === "byyard" ? "By Yard" : `local (${d.home})`} · rev ${d.rev}`);
			for (const p of Object.keys(d.files).sort()) console.log(`  ${p}`);
			for (const p of d.problems) console.log(`  ✗ ${p.path}: ${p.message}`);
		});
	}
	if (command === "run" && target) {
		const params = Object.fromEntries(
			flags("--param").map((pair) => {
				const at = pair.indexOf("=");
				if (at < 1) fail(`--param ${pair}: write it as <name>=<value>`);
				return [pair.slice(0, at), pair.slice(at + 1)];
			}),
		);
		done(await ask({ op: "mods.run", action: target, params }), (d) => {
			console.log(`${d.status.toUpperCase()} (${d.runId})${d.error ? ` · ${d.error}` : ""}`);
			for (const s of d.steps) console.log(`  ${s.ok ? "✓" : "✗"} ${s.type}${s.id ? ` ${s.id}` : ""}${s.note ? ` · ${s.note}` : ""}`);
			if (d.ask) console.log(`Waits for a person: ${d.ask}`);
			if (d.result !== undefined && d.result !== null) console.log(JSON.stringify(d.result, null, 2));
		});
	}
	if (command === "draft" && target) {
		const summary = flag("--summary");
		if (!summary) fail(usage);
		const files = readModDir(resolve(process.cwd(), positional[3] ?? "."));
		done(await ask({ op: "mods.draft", mod: target, summary, files }), (d) => {
			const dr = d.draft;
			console.log(`Draft ${dr.id} for ${target}: ${Object.keys(dr.changes).length} file(s) changed. A person approves, refines or rejects it on the mod's page; it is not live yet.`);
			for (const p of dr.problems ?? []) console.log(`  ✗ ${p.path}: ${p.message}`);
		});
	}
	fail(usage);
}

if (group === "incident" || group === "incidents") {
	if ((command ?? "list") === "list") {
		done(await ask({ op: "incidents.list" }), (d) => {
			if (!d.incidents.length) return console.log("No incidents.");
			table([["ID", "TITLE", "STATUS", "IMPACT", "STARTED"], ...d.incidents.map((i) => [i.id, i.title, `${i.status}${i.published ? "" : " (draft)"}`, i.impact, ago(i.startedAt)])]);
		});
	}
	if (command === "show") {
		if (!target) fail("usage: yard incident show <inc_…>");
		done(await ask({ op: "incidents.show", id: target }), (d) => {
			const i = d.incident;
			console.log(`${i.title} (${i.id}) · ${i.status} · ${i.impact} impact${i.published ? "" : " · draft, not on the public page"}`);
			for (const u of i.updates ?? []) console.log(`  ${u.createdAt} ${u.status}: ${u.body}`);
			const pm = d.postmortem;
			if (pm?.summary) console.log(`\nPostmortem${pm.published ? "" : " (not published)"}: ${pm.summary}`);
		});
	}
	if (command === "update") {
		const [, , id, status, text] = positional;
		if (!id || !status || !text) fail('usage: yard incident update <inc_…> <investigating|identified|monitoring|resolved> "<text>"');
		done(await ask({ op: "incidents.update", id, status, body: text }), (d) => console.log(`Posted: ${d.incident.title} is ${d.incident.status}.`));
	}
	if (command === "postmortem") {
		if (!target) fail("usage: yard incident postmortem <inc_…> [--brief]");
		const result = await followJob({ op: "incidents.postmortem", id: target, kind: own.includes("--brief") ? "brief" : "postmortem" }, "Drafting");
		done(result, (d) => {
			const draft = d.draft;
			if (draft.status === "error") {
				console.log(`The draft failed: ${draft.error}`);
				process.exit(1);
			}
			const c = draft.draft ?? {};
			for (const key of ["summary", "impact", "rootCause", "contributingFactors", "resolution", "lessons"]) if (c[key]) console.log(`${key}: ${c[key]}`);
			for (const o of c.observations ?? []) console.log(`observed: ${o.text} [${o.citations.join(", ")}]`);
			for (const h of c.hypotheses ?? []) console.log(`hypothesis: ${h.text} [${h.citations.join(", ")}]`);
			for (const a of c.actionItems ?? []) console.log(`action: ${a.title}`);
			console.log(`\nDraft ${draft.id}${draft.dropped ? ` (${draft.dropped} claim${draft.dropped === 1 ? "" : "s"} without evidence dropped)` : ""}. A person reviews and applies it in Monitors → Incidents.`);
		});
	}
	fail('usage: yard incident list | show <inc_…> | update <inc_…> <status> "<text>" | postmortem <inc_…> [--brief]');
}

if (group === "needs") {
	const usage = 'usage: yard needs set desktop [--os windows|macos|linux] [--real-screen] [--gpu] [--kvm] --why "<text>" | yard needs show';
	const showNeeds = (d: any) => {
		if (!d.need) return console.log("This project has not said what it needs (yard needs set).");
		console.log(`Needs: ${d.needLabel}${d.need.why ? ` (${d.need.why})` : ""}`);
		if (d.metHere) return console.log("This box's computer already has it: run the checks here.");
		const allowed = (d.runners ?? []).find((r: any) => (r.state === "confirmed" || r.state === "reported") && r.online);
		console.log(d.chosen ? `Remote runs go to ${d.chosen.name}: yard remote run -- <command>` : allowed ? `Remote runs go to ${allowed.name} (allowed in this workspace): yard remote run -- <command>` : "No computer that fits is allowed yet: a person presses Connect on the card in the chat.");
	};
	if ((command ?? "show") === "show") done(await ask({ op: "needs.show" }), showNeeds);
	if (command !== "set") fail(usage);
	if (target !== undefined && target !== "desktop" && target !== "machine") fail(usage);
	const os = flag("--os");
	if (os !== undefined && !["windows", "macos", "linux"].includes(os)) fail("--os is windows, macos or linux");
	const need = { desktop: target !== "machine", ...(os ? { os } : {}), ...(own.includes("--real-screen") ? { realScreen: true } : {}), ...(own.includes("--gpu") ? { gpu: true } : {}), ...(own.includes("--kvm") ? { kvm: true } : {}), why: flag("--why") ?? "" };
	done(await ask({ op: "needs.set", need }), (d) => {
		if (d.metHere) return console.log(`Saved (${d.needKey}). This box's computer already has it: run the checks here.`);
		if (d.chosen) return console.log(`Saved (${d.needKey}). Remote runs go to ${d.chosen}: yard remote run -- <command>`);
		console.log(`Saved (${d.needKey}).${d.posted ? " A card in the project's chat asks a person to connect a computer that fits." : ""} No computer that fits is allowed yet: say so in your reply and end your turn; the next one is told which computer was connected.`);
	});
}

if (group === "remote") {
	const STATE_LABEL: Record<string, string> = { confirmed: "confirmed", reported: "should work", "not-allowed": "fits, not allowed here yet", missing: "does not match" };
	// Asking first: who may let it run, and who did.
	const permission = (r: any): string => {
		const a = r.approval;
		if (!a) return "";
		if (a.state === "waiting") return `\n  waiting for permission on ${r.runnerName} (the Inbox, Settings → Machines, or the desktop app there)`;
		if (a.state === "standing") return `\n  allowed: ${a.by ?? "someone"} said ${a.choice === "computer" ? "always on this computer" : "always for this project"}`;
		if (a.state === "approved") return `\n  allowed by ${a.by ?? "its owner"}${a.choice === "once" ? " for this run" : a.choice === "computer" ? ", always on this computer" : ", always for this project"}`;
		return "";
	};
	const printRun = (r: any) => console.log(`${r.id}  ${r.state}${r.exitCode !== null ? ` (exit ${r.exitCode})` : ""}  on ${r.runnerName}  ${r.probe ? "probe" : r.command}${permission(r)}${r.error ? `\n  ${r.error}` : ""}`);
	if (command === "runners") {
		done(await ask({ op: "remote.runners" }), (d) => {
			if (d.need) console.log(`Need: ${d.needLabel}${d.metHere ? " (this box's computer has it)" : ""}`);
			if (!d.runners.length) return console.log("The organization has no other computers you can use.");
			table([["COMPUTER", "STATE", "ONLINE", "PLATFORM", "NOTE"], ...d.runners.map((r: any) => [`${r.name}${d.chosen?.id === r.id ? " *" : ""}`, STATE_LABEL[r.state] ?? r.state, r.online ? "yes" : "no", r.platform, r.outdated ? "needs an update" : r.missing.join(", ")])]);
			if (d.chosen) console.log("* picked for this project's remote runs");
			for (const r of d.runners) if (r.fix && !r.outdated) console.log(`${r.name}: ${r.fix}.`);
		});
	}
	if (command === "cancel") {
		if (!target) fail("usage: yard remote cancel <run>");
		done(await ask({ op: "remote.cancel", run: target }), (d) => printRun(d.run));
	}
	if (command === "status") {
		done(await ask({ op: "remote.status", ...(target ? { run: target } : {}) }), (d) => {
			printRun(d.run);
			for (const line of d.lines.slice(-200)) console.log(line);
			if (d.run.artifacts.length) console.log(`output: ${d.run.artifacts.length} file(s) in .yard/remote/${d.run.id}/${d.run.screenshots.length ? `; screenshots: ${d.run.screenshots.join(", ")}` : ""}`);
		});
	}
	if (command === "run") {
		const dash = args.indexOf("--");
		const words = dash > -1 ? args.slice(dash + 1) : [];
		if (!words.length) fail("usage: yard remote run [--timeout <minutes>] -- <command…>");
		// One argument is a shell command as written; several are quoted word by word.
		const quote = (w: string) => (/^[A-Za-z0-9_./:=@%+,-]+$/.test(w) ? w : `'${w.replace(/'/g, `'\\''`)}'`);
		const commandLine = words.length === 1 ? words[0]! : words.map(quote).join(" ");
		const timeout = flag("--timeout");
		const minutes = timeout === undefined ? undefined : Number(timeout);
		if (minutes !== undefined && (!Number.isInteger(minutes) || minutes < 1 || minutes > 120)) fail("--timeout is whole minutes, 1 to 120");
		const startedAt = Date.now();
		const started = await ask({ op: "remote.run", command: commandLine, ...(minutes ? { timeoutMinutes: minutes } : {}) }, 120_000);
		if (!started.ok) {
			if (json) done(started, () => {});
			fail(started.error ?? started.code ?? "refused");
		}
		let runId: string | undefined = started.data?.run?.id;
		if (!runId) console.error("yard: packing the worktrees takes a while; following the run once it starts…");
		let since = 0;
		let last: any = null;
		let asked = false;
		for (;;) {
			const res = await ask({ op: "remote.status", ...(runId ? { run: runId } : {}), since }, 60_000, true);
			if (res.ok) {
				const run = res.data.run;
				// Without its id yet: only a run started by this command counts.
				if (!runId && Date.parse(run.createdAt) >= startedAt - 5000) runId = run.id;
				if (runId === run.id) {
					if (!last) console.error(`yard: ${run.id} on ${run.runnerName}`);
					// Nothing runs there before its owner says yes; unanswered, it is cancelled after 30 minutes.
					if (run.approval?.state === "waiting" && !asked) {
						asked = true;
						console.error(`yard: waiting for permission: ${run.runnerName}'s owner is asked to run this (Inbox, Settings → Machines, or the desktop app there)`);
					}
					for (const line of res.data.lines) console.log(line);
					since = res.data.total;
					last = run;
					if (!["queued", "running"].includes(run.state)) break;
				}
			}
			await Bun.sleep(1000);
		}
		if (json) {
			console.log(JSON.stringify({ ok: true, data: { run: last } }));
		} else {
			console.error(`yard: ${last.id} ${last.state}${last.exitCode !== null ? ` (exit ${last.exitCode})` : ""}${last.error ? `: ${last.error}` : ""}`);
			if (last.artifacts.length) console.error(`yard: output in .yard/remote/${last.id}/${last.screenshots.length ? `; screenshots: ${last.screenshots.join(", ")}` : ""}`);
		}
		process.exit(last.state === "passed" ? 0 : last.exitCode || 1);
	}
	fail("usage: yard remote runners (or yard computers) | run [--timeout <minutes>] -- <command…> | status [<run>] | cancel <run>");
}

if (group === "feedback" && positional[1] === "connect" && positional.length === 2 && flag("--details") === undefined) {
	done(await ask({ op: "feedback.connect" }), (d) => {
		const form = d.form as { published: boolean; title: string; email: string; publicUrl: string; submitUrl: string } | null;
		console.log(`Feedback inbox of ${d.workspaceName} (${d.workspace}): ${d.settingsUrl}`);
		if (!form) {
			console.log("\nNo feedback form yet. A person who can edit the workspace sets one up on the Feedback page, under");
			console.log("Settings → Set up form, and publishes it. Build the feedback button and dialog anyway, reading the");
			console.log(`address from ${d.variable}; ask the person to set the form up and give you its submit address.`);
		} else {
			console.log(`\nForm      ${form.title} · ${form.published ? "published" : "draft (not published: it refuses entries until a person publishes it)"}`);
			console.log(`Submit    ${form.submitUrl}`);
			console.log(`Hosted    ${form.publicUrl}`);
			console.log(`Email     ${form.email === "required" ? "required" : form.email === "optional" ? "optional" : "off (not kept)"}`);
			console.log(`\nSet ${d.variable}=${form.submitUrl} for the app's server.`);
		}
		console.log(`\nPOST <${d.variable}> with Content-Type: application/json, from the app's server (browsers on other`);
		console.log("sites are refused). No key. It answers { \"id\": \"…\" }; 400 feedback_empty, 400 email_required, 429 too many.");
		table([["FIELD", "TYPE", "NOTE"], ...(d.fields as { name: string; type: string; note: string }[]).map((f) => [f.name, f.type, f.note])]);
		if (!d.canEdit) console.log("\nYou can only read this workspace: a person with edit access sets up and publishes the form.");
	});
}

if (group === "feedback") {
	// The title is optional; the details stand in for it. One of the two is needed.
	const title = positional[1] ?? "";
	const area = flag("--area");
	if (!title.trim() && !flag("--details")?.trim()) fail('usage: yard feedback ["<title>"] --details "<text>" [--area environment]');
	if (area !== undefined && area !== "environment") fail("--area can only be environment");
	done(await ask({ op: "feedback", title, details: flag("--details") ?? "", ...(area ? { area } : {}) }), () => console.log("Sent to the admins of this Yard server, with this computer's details (the Yard team gets it when they send feedback on). Say so in one line in your reply."));
}

fail(`unknown command ${group}\n\n${USAGE}`);
