// The Tickets board (mods/tickets): the workspace's tasks as tickets, in five columns that come from where each
// ticket's project stands (Review.state), never from dragging. It runs in a frame and reaches Yard only through
// `window.yard` (frame SDK v5): query and watch task, project and agent, call the core actions the mod lists under
// needs, write a ticket in Yard's own sidebar (`yard.compose`: a block editor with files and references), so the
// frame has no form, and read where a ticket's project stands (`yard.project`, `yard.image`) for its Project tab.
// A ticket opens as a page of its own (ticket.js, `#/T-52`): its description doc, its fields and context, Start work.
// A ticket is planned first: adding one never starts work; the person starts it from its page when it is ready.
// The logic up to `start()` is plain functions, so a test can run it without a page.
(function () {
	"use strict";

	/** The columns, in order: a ticket moves by what happens to it (picked, started, waiting on review, done), never by dragging. */
	var COLUMNS = [
		{ id: "backlog", label: "Backlog", empty: "Nothing waiting. Add a ticket above, or paste notes for AI to split." },
		{ id: "todo", label: "Todo", empty: "Pick who works on a ticket and it waits here until it starts." },
		{ id: "progress", label: "In progress", empty: "Nothing is being worked on now." },
		{ id: "review", label: "In review", empty: "No plan or work waits for review." },
		{ id: "done", label: "Done", empty: "Finished tickets land here." },
	];

	/** What a project waits on you for, by Review.state. */
	var NEEDS = { plan: "Plan to review", work: "Work to review", question: "Question" };

	var data = function (row, type) {
		return (row && row.components && row.components[type]) || null;
	};
	var rawId = function (id) {
		return String(id || "").replace(/^[a-z]+:/, "");
	};

	/** The ticket's agent or rule: its key in the agents list (`agent:<id>`), or null. */
	/** Who works on a ticket: `agent:<id>` for an agent or a rule, else `person:<userId>` for the person it is handed to, else null. */
	function agentKey(task) {
		var a = data(task, "Agent");
		if (a && (a.agentId || a.ruleId)) return "agent:" + (a.agentId || a.ruleId);
		var people = (data(task, "Assignee") || {}).userIds || [];
		return people[0] ? "person:" + people[0] : null;
	}

	/**
	 * The column of a ticket. Started: from its project's Review.state (a plan or work to review is In review; working
	 * or a question is In progress). Not started: Todo once someone is picked to work on it, else Backlog.
	 */
	function columnOf(task, project) {
		var status = (data(task, "Status") || {}).state;
		if (status === "dropped") return null;
		if (status === "done") return "done";
		var review = project ? data(project, "Review") : null;
		var state = review && review.state;
		if (state === "done") return "done";
		if (state === "plan" || state === "work") return "review";
		if (data(task, "Project")) return status === "review" && !state ? "review" : "progress";
		if (status === "review") return "review";
		if (status === "doing") return "progress";
		return agentKey(task) ? "todo" : "backlog";
	}

	/** Whether an item waits on a person: a plan or work to review, or a question. */
	function needsYou(item) {
		var review = item.project ? data(item.project, "Review") : null;
		return !!(review && NEEDS[review.state]);
	}

	/**
	 * Tickets by column, each with its project (or null). Higher priority first, then oldest, in Backlog and Todo;
	 * what waits on you first in progress; newest first in Done.
	 */
	function arrange(tasks, projects) {
		var byId = {};
		(projects || []).forEach(function (p) {
			byId[rawId(p.id)] = p;
		});
		var out = { backlog: [], todo: [], progress: [], review: [], done: [] };
		var ticketed = {};
		(tasks || []).forEach(function (task) {
			var link = data(task, "Project");
			var project = link ? byId[link.id] || null : null;
			if (project) ticketed[rawId(project.id)] = true;
			var column = columnOf(task, project);
			if (column) out[column].push({ task: task, project: project });
		});
		// A project that waits on you but was not started from a ticket (from a selection, a chat) shows too, so the
		// board says what the sidebar row counts.
		(projects || []).forEach(function (project) {
			var review = data(project, "Review") || {};
			if (ticketed[rawId(project.id)]) return;
			if (review.state === "plan" || review.state === "work") out.review.push({ task: null, project: project });
			else if (review.state === "question") out.progress.push({ task: null, project: project });
		});
		var number = function (item) {
			var label = (data(item.task, "Status") || {}).label || "";
			return Number(label.replace(/\D/g, "")) || 0;
		};
		var level = function (item) {
			return (data(item.task, "Priority") || {}).level || 0;
		};
		var planned = function (a, b) {
			return level(b) - level(a) || number(a) - number(b);
		};
		out.backlog.sort(planned);
		out.todo.sort(planned);
		out.progress.sort(function (a, b) {
			return Number(needsYou(b)) - Number(needsYou(a)) || number(a) - number(b);
		});
		out.done.sort(function (a, b) {
			return number(b) - number(a);
		});
		out.done = out.done.slice(0, 30);
		return out;
	}

	/** Priority words, as `!` writes them and the ticket shows them: 1 low, 2 medium, 3 high. */
	var PRIORITY = { 1: "low", 2: "medium", 3: "high" };

	/**
	 * One quick-add line: `Retry webhooks @Codex #api !high`. `@` names who works on it (the longest agent or rule
	 * name the text after it starts with, else one word), `#` a label, `!` a priority (`!`, `!!`, `!!!`, or `!low`,
	 * `!med`, `!high`, `!1`–`!3`). The rest is the title. `who` is what `@` named when no agent has that name.
	 */
	function parseQuick(line, agents) {
		var text = " " + String(line || "").replace(/\s+/g, " ") + " ";
		var out = { title: "", agent: null, who: null, label: null, priority: null };
		var names = (agents || [])
			.map(function (a) {
				return { id: a.id, name: String((data(a, "Title") || {}).text || "") };
			})
			.filter(function (a) {
				return a.name;
			})
			.sort(function (a, b) {
				return b.name.length - a.name.length;
			});
		text = text.replace(/ @(\S[^@#!]*)/, function (whole, rest) {
			var lower = rest.toLowerCase();
			var found = names.filter(function (a) {
				var n = a.name.toLowerCase();
				return lower === n || lower.indexOf(n + " ") === 0 || lower.trim() === n;
			})[0];
			if (found) {
				out.agent = found.id;
				return " " + rest.slice(found.name.length);
			}
			var word = rest.split(" ")[0];
			out.who = word;
			return " " + rest.slice(word.length);
		});
		text = text.replace(/ #([^\s#@!]{1,60})(?= )/, function (_m, label) {
			out.label = label.toLowerCase();
			return " ";
		});
		text = text.replace(/ (!{1,3})(low|lo|med|medium|high|hi|urgent|[1-3])?(?= )/i, function (_m, bangs, word) {
			var w = String(word || "").toLowerCase();
			out.priority = w ? (/^(low|lo|1)$/.test(w) ? 1 : /^(med|medium|2)$/.test(w) ? 2 : 3) : bangs.length;
			return " ";
		});
		out.title = text.replace(/\s+/g, " ").trim();
		return out;
	}

	/** Several lines (notes, a list) are for AI to split into tickets; one line is one ticket. */
	function isNotes(text) {
		return String(text || "").trim().split(/\n/).filter(function (l) {
			return l.trim();
		}).length > 1;
	}

	/** The agent field of a task for a choice in the agents list (`agent:wag_…` or `agent:crw_…`), or null. */
	function agentChoice(key, agents, whenFree) {
		if (!key) return null;
		var found = (agents || []).filter(function (a) {
			return a.id === key;
		})[0];
		if (!found) return null;
		var isRule = ((data(found, "Tags") || {}).tags || []).indexOf("rule") >= 0;
		var choice = isRule ? { ruleId: rawId(found.id) } : { agentId: rawId(found.id) };
		if (whenFree) choice.whenFree = true;
		return choice;
	}

	/**
	 * The phase of a progress file the work is in: the one with a step under way, else the first with a step left,
	 * else the last. Null without steps.
	 */
	function currentPhase(progress) {
		var phases = ((progress && progress.phases) || []).filter(function (p) {
			return p.steps && p.steps.length;
		});
		if (!phases.length) return null;
		var has = function (test) {
			return phases.filter(function (p) {
				return p.steps.some(test);
			})[0];
		};
		return (
			has(function (s) {
				return s.status === "in_progress";
			}) ||
			has(function (s) {
				return s.status !== "done";
			}) ||
			phases[phases.length - 1]
		);
	}

	/** Bytes as a person reads them: `820 B`, `14 KB`, `3.2 MB`. */
	function fileSize(bytes) {
		var n = Number(bytes) || 0;
		if (n < 1024) return n + " B";
		if (n < 1024 * 1024) return Math.round(n / 1024) + " KB";
		return (n / 1024 / 1024).toFixed(1) + " MB";
	}

	/** What a reference chip says before its label, by kind (`[[kind:target]](label)`). */
	var REF_KINDS = { image: "Image", file: "File", doc: "Doc", project: "Project", repo: "Repo", code: "Code", task: "Ticket", link: "Link", block: "Block" };

	/**
	 * A short Markdown subset (headings, lists, code, bold, inline code) as DOM nodes; never HTML from the text.
	 * References (`[[kind:target]](label)`) and attachments (`![title](path)`, `[title](path "N bytes")`) read as
	 * chips: the frame cannot load workspace files, so it names them.
	 */
	function markdown(doc, text) {
		var root = doc.createElement("div");
		root.className = "markdown";
		var lines = String(text || "").split("\n");
		var list = null;
		var para = [];
		var inline = function (parent, s) {
			var re = /(`[^`]+`|\*\*[^*]+\*\*|\[\[[a-z]+(?:-[a-z]+)*:[^\s]+?\]\]\((?:\\.|\([^()\n]*\)|[^()\n])*\)|!?\[[^\]\n]*\]\([^)\s]+(?: "[^"\n]*")?\))/g;
			var at = 0;
			var m;
			while ((m = re.exec(s))) {
				if (m.index > at) parent.appendChild(doc.createTextNode(s.slice(at, m.index)));
				var tok = m[0];
				var ref = /^\[\[([a-z-]+):([^\s]+?)\]\]\(((?:\\.|\([^()]*\)|[^()])*)\)$/.exec(tok);
				var link = ref ? null : /^(!?)\[([^\]]*)\]\(([^)\s]+)(?: "([^"]*)")?\)$/.exec(tok);
				var el;
				if (ref || link) {
					var kind = ref ? ref[1] : link[1] ? "image" : /^https?:/i.test(link[3]) ? "link" : "file";
					var label = ref ? ref[3].replace(/\\(.)/g, "$1") : link[2];
					var target = ref ? ref[2] : link[3];
					el = doc.createElement("span");
					el.className = "ref-chip";
					el.setAttribute("data-ref", kind);
					el.title = target;
					var what = doc.createElement("span");
					what.className = "ref-kind";
					what.textContent = REF_KINDS[kind] || kind;
					el.appendChild(what);
					el.appendChild(doc.createTextNode(label.trim() || target.split("/").pop()));
				} else {
					el = doc.createElement(tok[0] === "`" ? "code" : "strong");
					el.textContent = tok[0] === "`" ? tok.slice(1, -1) : tok.slice(2, -2);
				}
				parent.appendChild(el);
				at = m.index + tok.length;
			}
			if (at < s.length) parent.appendChild(doc.createTextNode(s.slice(at)));
		};
		var flush = function () {
			if (para.length) {
				var p = doc.createElement("p");
				inline(p, para.join(" "));
				root.appendChild(p);
				para = [];
			}
			list = null;
		};
		for (var i = 0; i < lines.length; i++) {
			var line = lines[i];
			if (/^```/.test(line)) {
				flush();
				var code = [];
				for (i++; i < lines.length && !/^```/.test(lines[i]); i++) code.push(lines[i]);
				var pre = doc.createElement("pre");
				var c = doc.createElement("code");
				c.textContent = code.join("\n");
				pre.appendChild(c);
				root.appendChild(pre);
				continue;
			}
			var h = /^(#{1,6})\s+(.*)$/.exec(line);
			var li = /^\s*(?:[-*]|\d+\.)\s+(.*)$/.exec(line);
			if (h) {
				flush();
				var hn = doc.createElement("h" + Math.min(h[1].length + 1, 3));
				inline(hn, h[2]);
				root.appendChild(hn);
			} else if (li) {
				if (para.length) flush();
				if (!list) {
					list = doc.createElement(/^\s*\d/.test(line) ? "ol" : "ul");
					root.appendChild(list);
				}
				var item = doc.createElement("li");
				// A checklist item has its own mark, so no bullet.
				if (/^\[( |x)\]/i.test(li[1])) item.className = "check";
				inline(item, li[1].replace(/^\[( |x)\]\s*/i, function (_m, x) {
					return x.trim() ? "✓ " : "○ ";
				}));
				list.appendChild(item);
			} else if (!line.trim()) flush();
			else {
				list = null;
				para.push(line.trim());
			}
		}
		flush();
		return root;
	}

	var logic = { COLUMNS: COLUMNS, NEEDS: NEEDS, columnOf: columnOf, arrange: arrange, agentChoice: agentChoice, agentKey: agentKey, markdown: markdown, currentPhase: currentPhase, fileSize: fileSize, needsYou: needsYou, parseQuick: parseQuick, isNotes: isNotes, PRIORITY: PRIORITY };

	function start(yard, doc) {
		var $ = function (id) {
			return doc.getElementById(id);
		};
		// `overview`: each project's Project tab as `yard.project` last gave it ({ value } or { error }), by raw id;
		// `images`: pictures read so far as data URLs, by project and path.
		var state = { tasks: [], projects: [], agents: [], computers: [], people: [], filter: null, open: null, tab: null, loaded: false, overview: {}, images: {} };

		/** `h("div", { className: "x", onclick: f }, child, "text")`. */
		var h = function (tag, props) {
			var el = doc.createElement(tag);
			Object.keys(props || {}).forEach(function (key) {
				var value = props[key];
				if (value === undefined || value === null || value === false) return;
				if (key.indexOf("on") === 0) el.addEventListener(key.slice(2), value);
				else if (key === "className" || key === "textContent" || key === "value" || key === "checked" || key === "disabled" || key === "type") el[key] = value;
				else el.setAttribute(key, value === true ? "" : String(value));
			});
			for (var i = 2; i < arguments.length; i++) {
				var child = arguments[i];
				if (child === null || child === undefined || child === false) continue;
				el.appendChild(typeof child === "string" ? doc.createTextNode(child) : child);
			}
			return el;
		};

		var toastTimer = 0;
		var toast = function (text) {
			var el = $("toast");
			el.textContent = text;
			el.hidden = false;
			clearTimeout(toastTimer);
			toastTimer = setTimeout(function () {
				el.hidden = true;
			}, 4000);
		};

		/** Runs a core action; a refusal or a "needs approval" is said, not thrown. */
		var call = function (action, args) {
			return yard.call(action, args).then(
				function (out) {
					if (out && out.needs_approval) {
						toast("Yard asks you to approve that first.");
						return null;
					}
					return out;
				},
				function (err) {
					toast(String((err && err.message) || err));
					return null;
				},
			);
		};

		var agentOf = function (key) {
			return (
				state.agents.filter(function (a) {
					return a.id === key;
				})[0] || null
			);
		};
		var nameOf = function (key) {
			if (String(key).indexOf("person:") === 0) {
				var p = state.people.filter(function (x) {
					return x.id === key;
				})[0];
				return p ? (data(p, "Title") || {}).text || "Someone" : "Someone who left";
			}
			var a = agentOf(key);
			return a ? (data(a, "Title") || {}).text || rawId(key) : "An agent that is gone";
		};
		var isRule = function (agent) {
			return ((data(agent, "Tags") || {}).tags || []).indexOf("rule") >= 0;
		};

		// ---- Loading ----------------------------------------------------------------------------------------------
		var loading = null;
		var load = function () {
			if (loading) return loading;
			loading = Promise.all([
				yard.query("task", { limit: 200 }),
				yard.query("project", { limit: 200 }),
				yard.query("agent", { limit: 200 }),
				// Runs on: the computers the workspace allows. Older hosts may refuse the read; the ticket then offers the workspace's machine only.
				yard.query("computer", { limit: 100 }).catch(function () {
					return [];
				}),
				// Works on it: the workspace's people. Older hosts have no such kind; the ticket then offers agents only.
				yard.query("person", { limit: 200 }).catch(function () {
					return [];
				}),
			])
				.then(function (r) {
					state.tasks = r[0] || [];
					state.projects = r[1] || [];
					state.agents = r[2] || [];
					state.computers = r[3] || [];
					state.people = r[4] || [];
					state.loaded = true;
					$("notice").hidden = true;
					if (!state.open) openFromHash();
					// The open ticket's project changed with the rest: read where it stands again.
					if (state.open && state.shownTab === "project") {
						Object.keys(state.overview).forEach(function (id) {
							fetchOverview(id);
						});
					}
					render();
					if (!state.open) readLive(arrange(state.tasks, state.projects));
				})
				.catch(function (err) {
					$("notice").textContent = "The board cannot read the workspace: " + String((err && err.message) || err);
					$("notice").hidden = false;
				})
				.then(function () {
					loading = null;
				});
			return loading;
		};
		var later = 0;
		var reload = function () {
			clearTimeout(later);
			later = setTimeout(load, 250);
		};

		// ---- The board ----------------------------------------------------------------------------------------------
		var shown = function (item) {
			return !state.filter || agentKey(item.task) === state.filter;
		};

		var diff = function (pr) {
			return h("span", { className: "diff" }, h("span", { className: "add" }, "+" + pr.additions), " ", h("span", { className: "del" }, "−" + pr.deletions));
		};
		var initials = function (name) {
			return String(name || "?")
				.split(/\s+/)
				.slice(0, 2)
				.map(function (w) {
					return w.charAt(0).toUpperCase();
				})
				.join("");
		};
		var bars = function (level) {
			var shown = Math.min(level, 3);
			return h("span", { className: "prio p" + shown, title: (PRIORITY[shown] || "high") + " priority", "aria-label": (PRIORITY[shown] || "high") + " priority" }, "▮▮▮".slice(0, shown) + "▯▯▯".slice(0, 3 - shown));
		};
		// A project's agent state (and its progress file's), in words.
		var STATE_WORDS = { running: "The agent is working", working: "The agent is working", background: "The agent is working", awaiting_input: "Waits for you", idle: "Idle", done: "Done", error: "Stopped on an error", closed: "Closed", setting_up: "Setting up", creating: "Setting up", stopped: "Stopped" };
		var stateWords = function (s) {
			return STATE_WORDS[s] || (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ") : "");
		};
		// What a started ticket's project is doing, from `yard.project` (read for the cards In progress): steps and the
		// last thing the agent did, or else the last thing it said, or else its state.
		var liveLines = function (project) {
			var o = state.overview[rawId(project.id)];
			o = o && o.value;
			if (!o) return null;
			var p = o.progress;
			var said = (o.chat || []).filter(function (m) {
				return m.role === "agent" && m.text.trim();
			});
			var last = (p && p.lastAction) || (said.length ? said[said.length - 1].text.trim().split("\n")[0] : null) || (o.state ? stateWords(o.state) : null);
			var out = h("div", { className: "card-live", "data-card-live": true });
			if (p && p.total) out.appendChild(h("span", { className: "steps" }, h("span", { className: "bar" }, h("span", { style: "width:" + Math.round((100 * p.done) / p.total) + "%" })), p.done + "/" + p.total + " steps"));
			if (last) out.appendChild(h("span", { className: "last", title: last }, last));
			return out.childNodes.length ? out : null;
		};

		// A project with no ticket: its card says what it waits for and opens the project.
		var projectCard = function (project) {
			var review = data(project, "Review") || {};
			var href = (data(project, "Preview") || {}).href;
			var meta = h("div", { className: "card-meta" }, h("span", { className: "tag warn" }, NEEDS[review.state]));
			if (review.criteriaTotal) meta.appendChild(h("span", null, review.criteriaDone + "/" + review.criteriaTotal + " criteria"));
			if (review.pr) meta.appendChild(diff(review.pr));
			return h(
				"button",
				{ type: "button", className: "card", "data-project": project.id, disabled: !href, onclick: function () { if (href) yard.open(href); } },
				h("div", { className: "card-top" }, h("span", { className: "ref" }, "Project")),
				h("div", { className: "card-title" }, (data(project, "Title") || {}).text || "Untitled"),
				review.state === "question" && review.question ? h("p", { className: "card-ask" }, "Asks: " + review.question) : null,
				meta,
			);
		};

		var card = function (item, column) {
			if (!item.task) return projectCard(item.project);
			var task = item.task;
			var status = data(task, "Status") || {};
			var review = item.project ? data(item.project, "Review") : null;
			var key = agentKey(task);
			var agent = data(task, "Agent") || {};
			var level = (data(task, "Priority") || {}).level;
			var tags = (data(task, "Tags") || {}).tags || [];
			var meta = h("div", { className: "card-meta" });
			tags.forEach(function (t) {
				meta.appendChild(h("span", { className: "label" }, t));
			});
			if (column === "todo" && agent.whenFree) meta.appendChild(h("span", { className: "tag info" }, "Starts when free"));
			if (column === "progress" && item.project && !review) meta.appendChild(h("span", { className: "tag" }, "Setting up"));
			if (review && NEEDS[review.state]) meta.appendChild(h("span", { className: "tag warn" }, NEEDS[review.state]));
			if (review && review.criteriaTotal && column !== "done") meta.appendChild(h("span", null, review.criteriaDone + "/" + review.criteriaTotal + " criteria"));
			if (review && review.pr && column !== "done") meta.appendChild(diff(review.pr));
			if (column === "done" && review && review.pr && review.pr.state === "merged") meta.appendChild(h("span", { className: "muted" }, "Merged #" + review.pr.number));
			var sp = h("span", { className: "sp" });
			meta.appendChild(sp);
			if (key) meta.appendChild(h("span", { className: "who", title: nameOf(key) }, h("span", { className: "avatar" }, initials(nameOf(key))), h("span", { className: "dot " + ((data(agentOf(key), "Status") || {}).state || "") })));
			else if (column === "backlog") meta.appendChild(h("span", { className: "muted" }, "Not picked"));
			return h(
				"button",
				{ type: "button", className: "card" + (state.open === task.id ? " open" : "") + (needsYou(item) ? " needs" : ""), "data-ticket": task.id, onclick: function () { openTicket(task.id); } },
				h("div", { className: "card-top" }, h("span", { className: "ref" }, status.label || ""), level ? bars(level) : null),
				h("div", { className: "card-title" }, (data(task, "Title") || {}).text || "Untitled"),
				column === "progress" && item.project ? liveLines(item.project) : null,
				review && review.state === "question" && review.question ? h("p", { className: "card-ask" }, "Asks: " + review.question) : null,
				meta,
			);
		};

		// Cards In progress show their project's steps and last action: read when the board is read, each at most
		// every 30 seconds (a project read also reads its chat and its changes).
		var readLive = function (cols) {
			var now = Date.now();
			cols.progress.slice(0, 12).forEach(function (item) {
				if (!item.task || !item.project) return;
				var id = rawId(item.project.id);
				var entry = state.overview[id];
				if (entry && entry.readAt && now - entry.readAt < 30000) return;
				(state.overview[id] = entry || {}).readAt = now;
				fetchOverview(id);
			});
		};

		var renderBoard = function () {
			var cols = arrange(state.tasks, state.projects);
			var root = $("columns");
			root.textContent = "";
			root.setAttribute("aria-busy", state.loaded ? "false" : "true");
			COLUMNS.forEach(function (col) {
				var items = cols[col.id].filter(shown);
				var list = h("div", { className: "cards" });
				if (!items.length) list.appendChild(h("p", { className: "empty" }, col.empty));
				items.forEach(function (item) {
					list.appendChild(card(item, col.id));
				});
				root.appendChild(
					h(
						"section",
						{ className: "column col-" + col.id, "data-column": col.id, "aria-label": col.label },
						h("header", { className: "column-head" }, h("h3", null, col.label), h("span", { className: "count" }, items.length ? String(items.length) : "")),
						list,
					),
				);
			});
			var open = cols.backlog.length + cols.todo.length + cols.progress.length + cols.review.length;
			var needs = cols.progress.concat(cols.review).filter(needsYou).length;
			$("summary").textContent = [open ? open + " open" : "", needs ? needs + (needs === 1 ? " needs you" : " need you") : ""].filter(Boolean).join(" · ");
			renderChips(cols);
			return cols;
		};

		var render = function () {
			renderBoard();
			renderPage();
		};

		var renderChips = function (cols) {
			var root = $("chips");
			root.textContent = "";
			var counts = {};
			["todo", "progress", "review"].forEach(function (c) {
				cols[c].forEach(function (item) {
					var k = agentKey(item.task);
					if (k) counts[k] = (counts[k] || 0) + 1;
				});
			});
			var chip = function (key, label, dot) {
				return h(
					"button",
					{ type: "button", className: "chip", "aria-pressed": state.filter === key ? "true" : "false", onclick: function () { state.filter = state.filter === key ? null : key; renderBoard(); } },
					dot === undefined ? null : h("span", { className: "avatar" }, initials(label), h("span", { className: "dot " + dot, title: dot === "free" ? "Free" : dot === "busy" ? "Working" : "Off" })),
					label,
					key && counts[key] ? h("span", { className: "count" }, String(counts[key])) : null,
				);
			};
			root.appendChild(chip(null, "Everyone"));
			state.agents.forEach(function (a) {
				root.appendChild(chip(a.id, (data(a, "Title") || {}).text || rawId(a.id), (data(a, "Status") || {}).state || "off"));
			});
		};

		// ---- The ticket page (ticket.js) ----------------------------------------------------------------------------
		// The open ticket is in the hash (`#/T-52`) where the frame may set it, so a reload comes back to it.
		var page = null;
		var setHash = function (ref) {
			try {
				if (typeof history !== "undefined" && history.replaceState) history.replaceState(null, "", ref ? "#/" + ref : "#");
			} catch (_err) {
				// A frame that may not change its address still opens the ticket.
			}
		};
		var openTicket = function (taskId, tab) {
			state.open = taskId;
			state.tab = tab || null;
			var task = state.tasks.filter(function (t) {
				return t.id === taskId;
			})[0];
			setHash(task ? (data(task, "Status") || {}).label : null);
			render();
		};
		var closeTicket = function () {
			state.open = null;
			state.tab = null;
			setHash(null);
			render();
		};
		/** The ticket the address names, once the tasks are read. */
		var openFromHash = function () {
			var ref = typeof location !== "undefined" && window.ticketsPageLogic ? window.ticketsPageLogic.hashTicket(location.hash) : null;
			if (!ref) return;
			var task = state.tasks.filter(function (t) {
				return (data(t, "Status") || {}).label === ref;
			})[0];
			if (task && state.open !== task.id) openTicket(task.id);
		};

		var projectRef = function (project) {
			return "project:" + rawId(project.id);
		};

		/**
		 * A reply to the project's agent. Where the app draws its own box (`yard.reply`, SDK 6), that: the composer's
		 * tools (`@` things, files, a screenshot, `/`) and who reads it (`to`). Else a plain box sent with
		 * `core.project.reply`.
		 */
		var reply = function (project, label, placeholder, done, to) {
			if (typeof yard.reply === "function") {
				var slot = h("div", { className: "reply-slot", "data-reply-slot": true, style: "min-height:76px" });
				// Drawn once the slot is in the page; the app follows it as it moves and goes when it does.
				requestAnimationFrame(function () {
					if (!slot.isConnected) return;
					yard.reply(projectRef(project), slot, { to: to || null, placeholder: to ? null : placeholder }).catch(function () {
						if (slot.isConnected) slot.replaceWith(plainReply(project, label, placeholder, done));
					});
				});
				return slot;
			}
			return plainReply(project, label, placeholder, done);
		};

		var plainReply = function (project, label, placeholder, done) {
			var box = h("textarea", { rows: 4, placeholder: placeholder });
			var send = h("button", {
				type: "button",
				className: "btn",
				textContent: label,
				onclick: function () {
					var text = box.value.trim();
					if (!text) return box.focus();
					send.disabled = true;
					call("core.project.reply", { project: projectRef(project), text: text }).then(function (out) {
						send.disabled = false;
						if (!out) return;
						box.value = "";
						toast(done);
						reload();
					});
				},
			});
			return h("div", { className: "field" }, box, h("div", { className: "actions" }, send));
		};

		var openProject = function (project) {
			var href = (data(project, "Preview") || {}).href;
			return href ? h("button", { type: "button", className: "btn ghost", textContent: "Open the project", onclick: function () { yard.open(href); } }) : null;
		};

		var planTab = function (item) {
			var project = item.project;
			if (!project) return [h("p", { className: "muted" }, item.task && agentKey(item.task) ? "No plan yet. Start the ticket and, in the plan-first flow, its agent writes a plan for you to approve here." : "No plan yet. Hand the ticket to an agent first.")];
			var review = data(project, "Review") || {};
			var text = (data(project, "Text") || {}).markdown || "";
			var out = [];
			// Who reads a reply here: the ticket's agent.
			var key = item.task ? agentKey(item.task) : null;
			var to = key && key.indexOf("agent:") === 0 ? nameOf(key) : null;
			if (review.state === "plan") {
				var approve = h("button", {
					type: "button",
					className: "btn primary",
					textContent: "Approve plan and start",
					onclick: function () {
						approve.disabled = true;
						call("core.project.approve", { project: projectRef(project) }).then(function (res) {
							approve.disabled = false;
							if (res) {
								toast("Approved. The agent starts the work.");
								reload();
							}
						});
					},
				});
				out.push(h("div", { className: "callout warn" }, h("strong", null, "Plan to review"), h("span", null, "The agent waits for you to approve its plan, or to ask for changes.")));
				out.push(text ? markdown(doc, text) : h("p", { className: "muted" }, "The plan is in the project."));
				out.push(h("div", { className: "actions" }, approve, openProject(project)));
				out.push(h("h3", null, "Ask for changes"));
				out.push(reply(project, "Send changes", "What to change in the plan", "Sent to the agent.", to));
			} else {
				out.push(h("p", { className: "muted" }, "The plan was approved."));
				if (text) out.push(markdown(doc, text));
				out.push(h("div", { className: "actions" }, openProject(project)));
			}
			return out;
		};

		/** Criteria met and the pull request, as a list of facts (empty when there are neither). */
		var reviewFacts = function (review) {
			var facts = h("dl", { className: "kv" });
			if (review.criteriaTotal) {
				var pct = Math.round((100 * (review.criteriaDone || 0)) / review.criteriaTotal);
				facts.appendChild(h("dt", null, "Criteria"));
				facts.appendChild(h("dd", null, h("div", null, review.criteriaDone + " of " + review.criteriaTotal + " met"), h("div", { className: "progress", role: "progressbar", "aria-valuenow": pct, "aria-valuemin": 0, "aria-valuemax": 100 }, h("span", { style: "width:" + pct + "%" }))));
			}
			if (review.pr) {
				facts.appendChild(h("dt", null, "Pull request"));
				facts.appendChild(h("dd", null, "#" + review.pr.number + " · " + review.pr.state + " · ", h("span", { className: "diff" }, h("span", { className: "add" }, "+" + review.pr.additions), " ", h("span", { className: "del" }, "−" + review.pr.deletions))));
			}
			return facts;
		};

		var reviewTab = function (item) {
			var project = item.project;
			if (!project) return [h("p", { className: "muted" }, "Nothing to review until the ticket is started.")];
			var review = data(project, "Review") || {};
			var out = [];
			var facts = reviewFacts(review);
			if (review.state === "work") {
				out.push(h("div", { className: "callout warn" }, h("strong", null, "Work to review"), h("span", null, review.pr ? "The agent finished. Look over the pull request and merge it." : "The agent finished. The work is ready to push.")));
				if (facts.childNodes.length) out.push(facts);
				if (review.summary) out.push(markdown(doc, review.summary));
				var done = h("button", {
					type: "button",
					className: "btn primary",
					textContent: "Mark the ticket done",
					onclick: function () {
						done.disabled = true;
						call("core.task.set", { task: item.task.id, status: "done" }).then(function (res) {
							done.disabled = false;
							if (res) reload();
						});
					},
				});
				out.push(h("div", { className: "actions" }, openProject(project), done));
				out.push(h("h3", null, "Ask for more"));
				out.push(reply(project, "Send changes", "What else to change", "Sent to the agent.", to));
			} else if (review.state === "question") {
				out.push(h("div", { className: "callout warn" }, h("strong", null, "Question"), h("span", null, "The agent stopped and waits for you.")));
				if (review.summary) out.push(markdown(doc, review.summary));
				out.push(reply(project, "Answer", "Your answer", "Answered. The agent goes on.", to));
				out.push(h("div", { className: "actions" }, openProject(project)));
			} else {
				out.push(h("p", { className: "muted" }, review.state === "done" ? "Done." : review.state === "plan" ? "The plan waits for you: see Plan." : "The agent is working on it."));
				if (facts.childNodes.length) out.push(facts);
				if (review.summary) out.push(markdown(doc, review.summary));
				out.push(h("div", { className: "actions" }, openProject(project)));
			}
			return out;
		};

		// ---- Project: where the ticket's project stands ---------------------------------------------------------------
		// Read with `yard.project` when the tab is drawn and again whenever the board reloads; pictures with
		// `yard.image`, one at a time as they are drawn, since the frame cannot load the app's files.
		var typing = function () {
			var a = doc.activeElement;
			return !!(a && a.tagName === "TEXTAREA" && a.value.trim());
		};
		var fetchOverview = function (id) {
			var entry = state.overview[id] || (state.overview[id] = {});
			if (entry.loading) return;
			if (typeof yard.project !== "function") {
				entry.error = "This Yard cannot show a project here. Reload the page.";
				return;
			}
			entry.loading = true;
			yard.project("project:" + id).then(
				function (value) {
					entry.loading = false;
					entry.value = value;
					entry.error = null;
					// Only the Project tab is drawn again (another tab may hold a reply being written), and not while
					// a reply is being written in it: the next read draws it.
					if (state.open && state.shownTab === "project" && page && !typing()) page.redraw();
					// The board's cards In progress show its steps and last action.
					if (!state.open) renderBoard();
				},
				function (err) {
					entry.loading = false;
					entry.error = said(err);
					if (state.open && state.shownTab === "project" && page) page.redraw();
				},
			);
		};

		var picture = function (projectId, path) {
			var key = projectId + "\n" + path;
			var img = h("img", { alt: path.split("/").pop(), loading: "lazy" });
			var frame = h("button", { type: "button", className: "shot", title: path, onclick: function () { frame.classList.toggle("wide"); } }, img);
			var cached = state.images[key];
			var show = function (url) {
				img.src = url;
			};
			if (typeof cached === "string") show(cached);
			else if (cached && cached.then) cached.then(show, function () {});
			else if (typeof yard.image === "function") {
				state.images[key] = yard.image("project:" + projectId, path).then(
					function (url) {
						state.images[key] = url;
						show(url);
						return url;
					},
					function (err) {
						state.images[key] = null;
						frame.classList.add("missing");
						frame.title = said(err);
						throw err;
					},
				);
				state.images[key].catch(function () {});
			}
			return frame;
		};

		var STEP_MARK = { done: "✓", in_progress: "●", blocked: "!", pending: "○" };

		var projectTab = function (item) {
			var project = item.project;
			if (!project) {
				return [
					h("p", { className: "muted" }, "Not started yet. Once you start the ticket, where its project stands shows here: its steps, screenshots, files and report."),
					h("p", { className: "muted" }, "Start it with Start work… when the description says everything the agent needs."),
				];
			}
			var id = rawId(project.id);
			var entry = state.overview[id];
			if (!entry || (!entry.value && !entry.error)) fetchOverview(id);
			entry = state.overview[id] || {};
			var review = data(project, "Review") || {};
			var out = [];
			var o = entry.value;
			if (!o) {
				out.push(entry.error ? h("p", { className: "callout warn" }, h("strong", null, "Cannot show the project"), h("span", null, entry.error)) : h("p", { className: "muted", "data-loading": true }, "Reading the project…"));
				var facts0 = reviewFacts(review);
				if (facts0.childNodes.length) out.push(facts0);
				out.push(h("div", { className: "actions" }, openProject(project)));
				return out;
			}

			// Where it stands: its state, its steps done, what it did last.
			var head = h("section", { className: "overview-state" });
			head.appendChild(h("div", { className: "overview-line" }, h("strong", null, stateWords(o.state)), o.progress && o.progress.total ? h("span", { className: "muted" }, o.progress.done + " of " + o.progress.total + " steps") : null));
			if (o.progress && o.progress.total) {
				var pct = Math.round((100 * o.progress.done) / o.progress.total);
				head.appendChild(h("div", { className: "progress", role: "progressbar", "aria-valuenow": pct, "aria-valuemin": 0, "aria-valuemax": 100 }, h("span", { style: "width:" + pct + "%" })));
			}
			if (o.progress && o.progress.lastAction) head.appendChild(h("p", { className: "last" }, h("span", { className: "muted" }, "Last: "), o.progress.lastAction));
			out.push(head);
			var facts = reviewFacts(review);
			if (facts.childNodes.length) out.push(facts);

			var phase = currentPhase(o.progress);
			if (phase) {
				var list = h("ol", { className: "steps" });
				phase.steps.forEach(function (s) {
					list.appendChild(h("li", { className: "step " + s.status }, h("span", { className: "mark", "aria-hidden": "true" }, STEP_MARK[s.status] || "○"), h("span", null, s.text)));
				});
				out.push(h("section", { className: "overview-part" }, h("h3", null, phase.title || "Steps"), list));
			}

			// What it changed, by file; the diff itself is in the project.
			if (o.changes && o.changes.length) {
				var adds = 0;
				var dels = 0;
				var changed = h("ul", { className: "files changes" });
				o.changes.forEach(function (c) {
					adds += c.additions;
					dels += c.deletions;
					changed.appendChild(h("li", null, h("span", { className: "name", title: c.repo + "/" + c.path }, c.path), h("span", { className: "diff" }, h("span", { className: "add" }, "+" + c.additions), " ", h("span", { className: "del" }, "−" + c.deletions))));
				});
				out.push(h("section", { className: "overview-part", "data-changes": true }, h("h3", null, "Changes ", h("span", { className: "muted" }, o.changes.length + (o.changes.length === 1 ? " file" : " files") + " · +" + adds + " −" + dels)), changed));
			}

			// The latest of its chat, and a reply the agent reads on its next step.
			if (o.chat && o.chat.length) {
				var talk = h("ol", { className: "chat" });
				o.chat.forEach(function (m) {
					talk.appendChild(h("li", { className: "msg " + m.role }, h("span", { className: "who" }, m.who), h("p", null, m.text)));
				});
				var agentSaid = o.chat.filter(function (m) {
					return m.role === "agent";
				});
				var to = agentSaid.length ? agentSaid[agentSaid.length - 1].who : null;
				out.push(h("section", { className: "overview-part", "data-chat": true }, h("h3", null, "Chat"), talk, reply(project, "Send", "Reply to the agent: it reads it on its next step.", "Sent. The agent reads it on its next step.", to)));
			}

			if (o.screenshots.length) {
				var shots = h("div", { className: "shots" });
				o.screenshots.slice(0, 8).forEach(function (path) {
					shots.appendChild(picture(id, path));
				});
				var more = o.screenshots.length > 8 ? h("p", { className: "muted" }, o.screenshots.length - 8 + " more in the project.") : null;
				out.push(h("section", { className: "overview-part", "data-screenshots": true }, h("h3", null, "Screenshots"), shots, more));
			}

			if (o.attachments.length) {
				var files = h("ul", { className: "files" });
				o.attachments.forEach(function (a) {
					files.appendChild(h("li", null, h("span", { className: "ref-kind" }, "File"), h("span", { className: "name" }, a.name), h("span", { className: "muted" }, fileSize(a.size))));
				});
				out.push(h("section", { className: "overview-part", "data-attachments": true }, h("h3", null, "Attachments"), files));
			}

			if (o.report && o.report.markdown.trim()) out.push(h("section", { className: "overview-part", "data-report": true }, h("h3", null, "Report"), markdown(doc, o.report.markdown)));
			else if (!phase && !o.screenshots.length && !o.attachments.length && !(o.chat && o.chat.length) && !(o.changes && o.changes.length)) out.push(h("p", { className: "muted" }, "No steps, chat, changes or screenshots yet. They show here as the agent works."));

			out.push(h("div", { className: "actions" }, openProject(project)));
			return out;
		};

		/** The agents and rules as options of a compose `select`: grouped, with "nobody yet" first. */
		var agentOptions = function () {
			var options = [{ value: "", label: "Nobody yet (Backlog)" }];
			state.agents.forEach(function (a) {
				var tags = (data(a, "Tags") || {}).tags || [];
				options.push({ value: a.id, label: (data(a, "Title") || {}).text || rawId(a.id), group: isRule(a) ? "Rules" : "Agents", hint: !isRule(a) && tags[1] ? tags[1] : undefined });
			});
			return options;
		};

		/** A refusal as words the sidebar shows (a "needs approval" reads as one too). */
		var said = function (err) {
			return String((err && err.message) || err || "That did not work.");
		};
		var tried = function (action, args) {
			return yard.call(action, args).then(function (out) {
				if (out && out.needs_approval) throw new Error("Yard asks you to approve that first.");
				return out;
			});
		};

		/** Opens Yard's sidebar to write in; an older Yard without it says so. */
		var compose = function (spec, onsubmit) {
			if (typeof yard.compose !== "function") {
				toast("This Yard cannot open the ticket sidebar. Reload the page.");
				return Promise.resolve(null);
			}
			return yard.compose(spec, onsubmit).catch(function (err) {
				toast(said(err));
				return null;
			});
		};

		var agentSelect = function (selected, name) {
			var select = h("select", { name: name || "agent" });
			select.appendChild(h("option", { value: "" }, "No one yet (Backlog)"));
			var people = h("optgroup", { label: "People" });
			state.people.forEach(function (p) {
				var option = h("option", { value: p.id }, (data(p, "Title") || {}).text || "Someone");
				if (p.id === selected) option.selected = true;
				people.appendChild(option);
			});
			var agents = h("optgroup", { label: "Agents" });
			var rules = h("optgroup", { label: "Rules" });
			state.agents.forEach(function (a) {
				var tags = (data(a, "Tags") || {}).tags || [];
				var detail = isRule(a) ? "" : tags[1] ? " · " + tags[1] : "";
				var option = h("option", { value: a.id }, ((data(a, "Title") || {}).text || rawId(a.id)) + detail);
				if (a.id === selected) option.selected = true;
				(isRule(a) ? rules : agents).appendChild(option);
			});
			if (people.childNodes.length) select.appendChild(people);
			if (agents.childNodes.length) select.appendChild(agents);
			if (rules.childNodes.length) select.appendChild(rules);
			return select;
		};

		var defaultTab = function (item) {
			var review = item.project ? data(item.project, "Review") : null;
			if (review && review.state === "plan") return "plan";
			if (review && (review.state === "work" || review.state === "question")) return "review";
			if (item.project) return "project";
			return "ticket";
		};

		/** The open ticket's page, or the board when none is open (or it is gone). */
		var renderPage = function () {
			var task = state.open
				? state.tasks.filter(function (t) {
						return t.id === state.open;
					})[0]
				: null;
			// Not read yet: keep what is open; read and gone: back to the board.
			if (state.open && !task && state.loaded) state.open = null;
			doc.querySelector(".board-page").hidden = !!state.open;
			if (!page) return;
			if (!task) return page.show(null);
			var link = data(task, "Project");
			var project = link
				? state.projects.filter(function (p) {
						return rawId(p.id) === link.id;
					})[0] || null
				: null;
			page.show({ task: task, project: project });
		};

		// ---- New ticket ---------------------------------------------------------------------------------------------
		// Written in Yard's sidebar (`yard.compose`), sent with core actions: no form, which the frame's sandbox refuses.
		// Adding plans the work and nothing more: the ticket waits in Backlog or Todo until the person starts it.
		var newTicket = function () {
			compose(
				{
					heading: "New ticket",
					submit: "Add ticket",
					title: { label: "Title", placeholder: "Fix the checkout total on mobile", value: "" },
					body: { label: "Details", placeholder: "What done looks like. Attach files, or @ a doc, project or repo.", value: "" },
					fields: [
						{ name: "agent", label: "Hand to", type: "select", value: state.filter || "", options: agentOptions() },
						{
							name: "flow",
							label: "Flow",
							type: "select",
							value: "",
							options: [
								{ value: "", label: "The workspace's default" },
								{ value: "spec", label: "Plan first, then work" },
								{ value: "direct", label: "Straight to work" },
							],
						},
					],
				},
				function (v) {
					var title = v.title.trim();
					var choice = agentChoice(v.fields.agent, state.agents, false);
					if (!title) return "Give the ticket a title.";
					if (choice && v.fields.flow) choice.flow = v.fields.flow;
					return tried("core.task.create", { title: title, body: v.body || undefined, agent: choice || undefined }).then(function (out) {
						toast((out.ref || "The ticket") + " added. Start it from the ticket when it is ready.");
						reload();
					}, said);
				},
			);
		};

		// ---- Quick add ----------------------------------------------------------------------------------------------
		// One line is one ticket (`Retry webhooks @Codex #api !high`, Enter adds it to Backlog, or Todo with someone
		// picked); several lines are notes that AI splits into tickets (`tickets.from-notes`).
		var quickBusy = false;
		var quickState = function () {
			var text = $("quick-text").value;
			var notes = isNotes(text);
			var parsed = notes ? null : parseQuick(text, state.agents);
			var bits = [];
			if (parsed && parsed.agent) bits.push(nameOf(parsed.agent));
			if (parsed && parsed.who) bits.push("@" + parsed.who + "? nobody by that name");
			if (parsed && parsed.label) bits.push("#" + parsed.label);
			if (parsed && parsed.priority) bits.push(PRIORITY[parsed.priority] + " priority");
			$("quick-parsed").textContent = notes ? "Notes: AI splits them into tickets" : bits.join(" · ");
			$("quick-add").textContent = notes ? "Split with AI" : "Add";
			$("quick-add").disabled = quickBusy || !(notes ? text.trim() : parsed.title && !parsed.who);
			var el = $("quick-text");
			el.style.height = "";
			el.style.height = Math.min(el.scrollHeight, 240) + "px";
			return { text: text, notes: notes, parsed: parsed };
		};
		var fromNotes = function (notes) {
			return tried("tickets.from-notes", { notes: notes }).then(function (out) {
				var made = ((out && out.tickets) || []).length;
				toast(made ? made + (made === 1 ? " ticket" : " tickets") + " added to Backlog." : "AI found nothing to do in those notes.");
				reload();
			});
		};
		var quickAdd = function () {
			var q = quickState();
			if ($("quick-add").disabled) return;
			quickBusy = true;
			quickState();
			var done = function (ok) {
				quickBusy = false;
				if (ok) $("quick-text").value = "";
				quickState();
			};
			if (q.notes) {
				fromNotes(q.text).then(
					function () {
						done(true);
					},
					function (err) {
						toast(said(err));
						done(false);
					},
				);
				return;
			}
			var p = q.parsed;
			tried("core.task.create", { title: p.title, area: p.label || undefined, impact: p.priority || undefined, agent: agentChoice(p.agent, state.agents, false) || undefined }).then(
				function (out) {
					toast((out.ref || "The ticket") + " added to " + (p.agent ? "Todo" : "Backlog") + ".");
					done(true);
					reload();
				},
				function (err) {
					toast(said(err));
					done(false);
				},
			);
		};
		var planNotes = function () {
			compose(
				{
					heading: "Ask AI to plan",
					submit: "Split into tickets",
					body: { label: "Notes", placeholder: "Paste a chat, meeting notes or a list. Each thing to do becomes a ticket in Backlog.", value: "" },
				},
				function (v) {
					if (!String(v.body || "").trim()) return "Paste the notes to split.";
					return fromNotes(v.body).then(null, said);
				},
			);
		};
		// ---- Wiring -------------------------------------------------------------------------------------------------
		$("new-ticket").addEventListener("click", newTicket);
		$("plan-notes").addEventListener("click", planNotes);
		$("quick-add").addEventListener("click", quickAdd);
		$("quick-text").addEventListener("input", quickState);
		$("quick-text").addEventListener("keydown", function (e) {
			// Enter adds a line; in notes (several lines) ⌘/Ctrl+Enter splits them, and Enter starts a new line.
			if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
			if (isNotes($("quick-text").value) && !(e.metaKey || e.ctrlKey)) return;
			e.preventDefault();
			quickAdd();
		});
		page =
			typeof window !== "undefined" && typeof window.ticketsPage === "function"
				? window.ticketsPage({
						yard: yard,
						doc: doc,
						h: h,
						$: $,
						data: data,
						rawId: rawId,
						call: call,
						tried: tried,
						said: said,
						toast: toast,
						markdown: markdown,
						compose: compose,
						reload: reload,
						state: state,
						agentSelect: agentSelect,
						agentChoice: agentChoice,
						agentKey: agentKey,
						agentOf: agentOf,
						nameOf: nameOf,
						tabs: { project: projectTab, plan: planTab, review: reviewTab },
						defaultTab: defaultTab,
						close: closeTicket,
					})
				: null;
		if (typeof window !== "undefined") window.addEventListener("hashchange", openFromHash);
		doc.addEventListener("keydown", function (e) {
			// Esc in the title puts it back; anywhere else on the page it goes back to the board.
			if (e.key === "Escape" && state.open && doc.activeElement !== $("ticket-title")) closeTicket();
		});

		["task", "project", "agent"].forEach(function (kind) {
			yard.watch(kind, reload);
		});
		// Agents' states and pull requests change without an entity event: read again now and then too.
		setInterval(load, 30000);
		render();
		load();
	}

	if (typeof window !== "undefined" && window.yard && typeof document !== "undefined") start(window.yard, document);
	else if (typeof globalThis !== "undefined") globalThis.ticketsBoard = logic;
})();
