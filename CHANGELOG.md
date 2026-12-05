# Changelog

## Unreleased

- Quick start (on by default, Settings): agents get straight to the job instead of reading rule files, memory and handovers first, so simple jobs feel as quick as the ChatGPT and Codex apps.
- Permission popups from any chat show bottom right wherever you are, with a link to the chat and a one-click "Bypass this chat". The Coordinator can ask once to turn on Bypass for several chats (coord_allow).
- Plugins: Remove button on hover, "Add to the rest" / "Remove from all" in the details sheet.
- 18 more languages (31 in all).
- Coordinator page: a live family tree of your chats, projects and sub-sessions. Brackets redraw smoothly as chats start and end, and a pulse runs along the line when the Coordinator and a chat message each other. Filter by age (24 hours to all). New session and Clear buttons; one chat called Coordinator, no title.
- Sub-sessions: any agent can split a job into helper chats (session_spawn / session_message / session_list / session_stop). They show nested under the parent with a bendy line and report back when done.
- Stop really stops: the whole process tree ends, and the Coordinator can't restart a chat you stopped until you send a message there yourself.
- Compact: the context shows the summary plus the agent's setup (not 0), messages from before the compact fold away, and auto-compact is always on (default 250K or 85% of the model's space).
- Projects open as their own page (Overview, Project.md, Memory, Chats, Manager). Each project has a shared Project.md every agent reads. A project manager (a copy of the Coordinator for one project) replaces the Conductor.
- Add an agent: 311 agents (every OpenAI-style provider from models.dev), filters (Subscriptions, API keys, Coding apps, On this PC, Websites, Free), a table, and a live Connect flow that checks your key.
- Agents no longer open their own "automated test" Chrome: browser add-ons that do that are switched off inside AgentDock, and agents use your Chrome through the extension or AgentDock's built-in browser (its Browser tab opens by itself).
- Replies type in quickly instead of appearing all at once. Maker logos fill their circles. The waves show behind every page. Plugins moved into More; Coordinator sits above Agents. The language list shows flags.
- Extension 2.0.7: a Connect / Connected button instead of the chain icon; agents outside AgentDock show their logo in Tabs.
- Two sessions on the same agent each get their own Chrome tab group ("Claude", "Claude 2", same colour), so you can see which session uses which tab.
- The "controlling this tab" label stays the same size on zoomed-out pages (spreadsheets).
- Tabs an agent is using have a softer pulsing edge glow, the moving lines round the page edge are gone (a light now runs round the label instead), and the "controlling this tab" label shows the agent logo properly.
- Chrome side panel 2.0: looks like the app, opens straight away from its last state, and shows chats and group chats in one list. Group chats are the same ones as in the app and on the phone. New chat starts from the model the agent used last; a new group chat starts with the agents from your last group.
- The Gemini logo shows again (it was blank where it appeared more than once).
- New screenshots and an animated start screen in the README.

## v1.5.2

- Chrome asks "Allow remote debugging?" once per Chrome start. A small link keeper (chrome-link.mjs) holds the link, so restarting AgentDock no longer makes Chrome ask again, and popups no longer pile up while you are away.
- Phone: away from home works through a sealed relay (the website only sees scrambled data). Settings > Phone has "Use it away from home".
- Phone can now use Projects, Scripts, Schedules and the Coordinator, and archive or delete chats and group chats (they stay in step with the PC).
- A message sent while an agent is replying now steers it: the reply stops and your message goes next.
- Picture requests go straight to the picture route instead of reading project files first.
- Archiving the open chat closes it. Group chats can be archived.
- Agent tabs in Chrome show who is in control with each agent's colour and logo.
- Codex is found reliably after a restart.

## v1.5.0

- Agent page rebuilt: one clean column with status, allowance, chats, settings and details. The sign-in button only shows when an agent needs it.
- Pasting a sign-in code: the button itself shows Sending, then Connected, instead of a pop-up.
- ChatGPT (Codex) agents now show their allowance, and no longer say "Sign in again" when they are signed in.
- AgentDock needs your Kapyari account. Your agents and chats belong to it and are hidden while you are signed out (nothing is deleted).
- Account menu tidied: Manage account, then Sign out at the bottom. Save all chats moved to Settings.
- Browsers button opens a list of each browser and where it is connected.
- Type / in a chat for a list of commands that filters as you type. Pick with the mouse, or arrows and Enter/Tab. Your agent's own commands and skills are passed straight through.
- Group chat setup rebuilt: a list of your agents with a switch, model and reasoning for each, and clearer steps.
- Sidebar status is plain coloured text.
- New: Settings > Phone lets the AgentDock phone app use your agents over your home Wi-Fi (off until you switch it on, paired with a 6-digit code).

## v1.4.1

- Update pill: a thin blue-purple line runs round its edge instead of a glow.

## v1.4.0

- Coordinator: pick one agent and model in Settings > Coordinator to keep all your other chats in check. It sees a live board of every chat, reads them, sends messages (queued, or "now" to interrupt), stops runaway runs and starts new chats, then tells you where things stand in a few lines. It asks you before anything risky.
- Memory keeper: a cheap, fast model writes a one-line status for each chat after it replies, so the Coordinator reads summaries instead of whole chats.
- Watch my chats (optional): when chats finish or fail, the Coordinator gets one short check-in, at most every 3 minutes.
- Compact is now a proper button with an arrow: Compact now, or pick when the chat compacts itself (after every reply, at 250K, 500K or 1M, or off). The Coordinator can set this too.
- Updates show as a pill in the header ("Update 1.4.0 is available"); click it to restart into the new version.

## v1.3.0

- Kapyari account: sign in with Google, Steam, X or email (Apple and Discord coming) so Pro and your settings follow you to every PC and the phone app. Sign-in happens in your own browser; AgentDock never sees your password.
- Browsers bar at the top: Chrome connects with one click (Firefox, Opera and Edge coming). When an agent is using a browser a pill says so, with a View button for the live picture.
- Agents list: white status on black with a neon edge (green ready, amber at a limit, red signed out). A working agent's edge runs round in a loop, and it shows how many chats it is busy in.
- Live status says what the agent is thinking or doing, not just "Working".
- New working animation: four dots in the logo colours that turn and snap into squares.
- Queued messages sit in a slim tray on top of the message box, with Edit, Send now and Remove.
- Opening a chat: a quick logo bounce, then the side panel slides in. The side panel only shows when a chat is open.
- Message buttons moved to the right. Quick tooltips instead of the slow browser ones.
- Renaming a chat no longer cuts the box off on the left.
- Fixed short freezes: the hub no longer re-runs slow app lookups on every request, and long chats no longer redraw all their text every second.

## v1.2.0

- Sidebar: one clean row per agent instead of a cluster of circles. Cleaner chat rows with clear archive and delete icons on hover.
- Tick chats in Recent to archive or delete them together.
- Account menu: proper settings gear, "Allowances" instead of Usage, and a second click closes it.
- 12 more languages, picked from the account menu.
- Chats open faster; the side panel loads in behind with placeholders.
- New Connectors section in the side panel for Claude and Codex.
- Redesigned Agents page, agent page (with a back button) and Add agent page with large logo banners.
- Group chats: stacked agent icons in the list and a compact call strip at the top.
- New chat screen without the box behind it.
- Settings > Browsers: put Chrome, Edge, Brave and the built-in browser in order of choice (Firefox coming).
- Mobile app card in Settings.

## v1.1.0

- Approval cards: agents ask before risky steps and you click Allow, Always allow in this chat, or Deny. Agents can also ask questions or request access with a card.
- Live checklist: agents show their plan and tick steps off as they go.
- New Usage page: what each connected plan has left.
- Bring your own API key: Claude Code and Codex on pay-as-you-go credits, plus OpenAI, Anthropic and xAI chat.
- Picture requests in a Codex chat go to ChatGPT, so they use the ChatGPT allowance.
- Chats: search on top, right-click menu, tick several chats to archive or delete them together.
- Rebuilt pages: Projects, Scripts (beta), GitHub (one-click connect that works), Terminal (tabs, text size, copy).
- Browser tab is wider and agents can open it to show you a page. Right panel icons are bigger and cleaner.
- Fewer spinners: only the chat that is working spins.
- Chrome: stronger glow in the agent colour while it works in a tab.

## v1.0.0: first public release

- Chat with Claude Code, Codex, Grok, Gemini CLI and more from one desktop app.
- Group chats: several agents take turns, or talk freely, on one job.
- Projects with shared team memory.
- Agents can share your real Chrome tabs, with coloured outlines showing who is using which tab.
- Built-in browser, terminal and file panel.
- Plugins (MCP servers) added to every agent in one click.
- Light and dark themes.

Known issues:

- Windows only.
- Some extra agents need a one-time sign-in in their own CLI.
