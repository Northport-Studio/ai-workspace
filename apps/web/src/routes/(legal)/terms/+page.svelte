<script lang="ts">
	import { LEGAL } from "#lib/marketing/legal.ts";
	import Seo from "#lib/marketing/Seo.svelte";
</script>

<Seo title="Terms of Service · Yard" description="The terms for using Yard: accounts and organizations, your content and code, AI agents and their output, runners, acceptable use and liability." path="/terms" />

<article>
	<h1>Terms of Service</h1>
	<p class="meta">Effective {LEGAL.effective}</p>

	<div class="summary">
		<p><strong>In short.</strong></p>
		<ul>
			<li>Your content and code stay yours. We only use them to run the Service for you.</li>
			<li>AI agents act with your accounts and at your direction. Review what they produce before you merge it: you are responsible for it.</li>
			<li>Runners execute code. Only register runners you control, and only give workspace access to people you trust.</li>
			<li>Do not use Yard to break the law, attack systems or abuse shared machines.</li>
		</ul>
	</div>

	<h2 id="agreement">1. The agreement</h2>
	<p>
		These terms are an agreement between you and {LEGAL.operator} ("Yard", "we", "us") for your use of the service at {LEGAL.site}, its API and its runner software (the "Service"). By creating an account or using the Service you
		accept them. If you use the Service for a company or other organization, you accept them for that organization and confirm you are allowed to.
	</p>
	<p>You must be at least 16 years old, and old enough to enter a contract where you live, to use the Service.</p>

	<h2 id="accounts">2. Accounts and organizations</h2>
	<ul>
		<li>Give accurate information, keep your password secret, and tell us promptly if you think your account has been used by someone else. You are responsible for what happens under your account.</li>
		<li>
			An organization's owners and admins control it: they invite and remove members, set roles, connect repositories, register runners and configure storage. If you join an organization, its owners and admins can see and manage
			the work you do in it.
		</li>
		<li>One person per account. Do not share sign-ins.</li>
	</ul>

	<h2 id="content">3. Your content</h2>
	<p>
		"Your content" is everything you or your organization put into the Service or create with it: canvases, notes, files, specs, chat messages, source code and the changes made to it. You keep all rights in your content. You give
		Yard a limited licence to host, copy, transmit and display it only as needed to provide the Service to you and the people you share it with.
	</p>
	<p>You confirm that you have the rights needed to put your content into the Service, including the right to give AI agents access to the repositories you mount.</p>
	<p>We do not use your content to train AI models.</p>

	<h2 id="agents">4. AI agents and their output</h2>
	<ul>
		<li>
			Yard runs third-party AI coding agents (such as Claude Code, Codex and Cursor) inside containers on a runner, using the account <em>you</em> signed in with at that agent's provider. Your use of an agent is also governed by
			your agreement with its provider, including its usage limits, fees and policies. Yard is not a party to that agreement and is not responsible for the provider's service.
		</li>
		<li>
			Agents act on your instructions and with your permissions. They can read the workspace they run in and change files and code in their task container. They do not push or open pull requests: a person does that, and it is
			done in that person's name.
		</li>
		<li>
			<strong>AI output can be wrong.</strong> Specs, code and other output may be inaccurate, insecure, incomplete, or similar to existing material. You are responsible for reviewing, testing and deciding whether to use, commit
			or merge anything an agent produces, and for the consequences of doing so.
		</li>
		<li>As between you and Yard, output produced for you is your content, to the extent the law and the agent provider's terms allow.</li>
	</ul>

	<h2 id="runners">5. Runners</h2>
	<ul>
		<li>
			A runner is a machine that hosts workspaces and executes code: shells, agents and anything in your repositories. If you register your own runner, you are responsible for that machine, its network, its security and its costs,
			and you understand that the Service will run the code that your organization's members start on it.
		</li>
		<li>Only install the runner on machines you are allowed to use for this, and keep the runner token secret.</li>
		<li>On runners operated by Yard, do not attempt to break out of containers, reach other customers' data, mine cryptocurrency, or use them for work unrelated to your workspaces. We may limit or stop workloads that harm others.</li>
	</ul>

	<h2 id="third-parties">6. GitHub, storage and other services</h2>
	<p>
		When you connect GitHub or configure a storage bucket, you authorise Yard to act on those services for you as described in the app: read the repositories you choose, push branches and open or merge pull requests when you ask,
		and read and write workspace files in your bucket. Those services are governed by their own terms, and you are responsible for your accounts with them.
	</p>

	<h2 id="acceptable-use">7. Acceptable use</h2>
	<p>You will not, and will not let anyone else, use the Service to:</p>
	<ul>
		<li>break the law or infringe anyone's rights, including intellectual property and privacy rights;</li>
		<li>upload or run malware, or attack, scan or disrupt systems you do not own or have permission to test;</li>
		<li>access another organization's data, or probe or bypass the Service's security or usage limits;</li>
		<li>send spam, or create accounts by automated means;</li>
		<li>resell the Service or offer it to others as your own, unless we have agreed to that in writing;</li>
		<li>use an AI agent in a way its provider prohibits.</li>
	</ul>

	<h2 id="software">8. The software</h2>
	<p>
		We grant you a personal, non-exclusive, non-transferable right to use the Service under these terms. The Service, its design and its name belong to Yard. Open-source components are licensed under their own licences. If you send
		us feedback, we may use it without obligation to you.
	</p>

	<h2 id="fees">9. Fees</h2>
	<p>
		The Service is currently offered without charge. If we introduce paid plans, we will show the prices and terms before you are charged, and nothing will be charged without your agreement. Costs of services you bring yourself
		(agent providers, GitHub, storage, your own runners) are yours.
	</p>

	<h2 id="availability">10. Availability and changes</h2>
	<p>
		The Service is under active development. Features may change, and we do not promise that the Service will be uninterrupted or error-free. We will give reasonable notice before removing something you are likely to depend on.
		Keep your own copies of anything important: your repositories remain on your git host, and you can configure your own storage bucket.
	</p>

	<h2 id="termination">11. Ending the agreement</h2>
	<ul>
		<li>You can stop using the Service and delete your account or organization at any time.</li>
		<li>We may suspend or end access if you seriously or repeatedly break these terms, if required by law, or to protect the Service or others. Where we reasonably can, we will warn you first and give you a chance to fix it.</li>
		<li>
			After the agreement ends, your content is deleted according to the <a href="/privacy#retention">retention described in the Privacy Policy</a>. Content on runners and buckets you operate stays with you.
		</li>
	</ul>

	<h2 id="warranty">12. Disclaimer</h2>
	<p>
		The Service, including everything AI agents produce through it, is provided "as is" and "as available". To the extent the law allows, Yard disclaims all warranties, express or implied, including merchantability, fitness for a
		particular purpose and non-infringement. Nothing in these terms removes rights you have under consumer law that cannot be waived.
	</p>

	<h2 id="liability">13. Limitation of liability</h2>
	<p>
		To the extent the law allows, Yard is not liable for indirect, incidental, special or consequential damages, or for lost profits, revenue, data or goodwill, arising from the Service; and Yard's total liability for all claims
		relating to the Service is limited to the greater of the amounts you paid Yard for the Service in the twelve months before the claim and 100 US dollars. These limits do not apply to liability that cannot be limited by law.
	</p>

	<h2 id="indemnity">14. Your responsibility to us</h2>
	<p>If someone brings a claim against Yard because of your content, the code you run, or your breach of these terms, you will cover Yard's reasonable costs and losses from that claim, to the extent the law allows.</p>

	<h2 id="general">15. General</h2>
	<ul>
		<li><strong>Changes to these terms.</strong> We may update them. If a change matters, we will tell account holders by email or in the app before it takes effect. Continuing to use the Service after that means you accept it.</li>
		<li><strong>Law and disputes.</strong> These terms are governed by the law of the place where the operator of the Service is established, and disputes go to the courts there, unless the law where you live gives you other rights.</li>
		<li><strong>The rest.</strong> If part of these terms cannot be enforced, the rest still applies. Not enforcing a term is not a waiver of it. You may not transfer this agreement without our consent.</li>
	</ul>

	<h2 id="contact">16. Contact</h2>
	<p>
		Questions about these terms: <a href={`mailto:${LEGAL.legalEmail}`}>{LEGAL.legalEmail}</a>. For how we handle personal information, see the <a href="/privacy">Privacy Policy</a>.
	</p>
</article>
