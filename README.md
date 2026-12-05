<p align="center">
  <img src="desktop/icon.png" width="96" alt="AgentDock icon" />
</p>

<h1 align="center">AgentDock</h1>
<p align="center"><b>Every AI agent and every account, in one place.</b><br />Connect as many Claude, Codex, Grok and Gemini accounts as you like and run them side by side as one team.<br />No more switching accounts or signing in and out of extensions and desktop apps.</p>
<p align="center">Community Edition by <a href="https://kapyarilabs.com">Kapyari Labs</a></p>

<p align="center"><img src="docs/start.gif" alt="AgentDock start screen with four agents ready" /></p>

## What it does

- **One app, many agents.** Chat with each AI coding agent you already use, from one window.
- **Many accounts of the same agent.** Add as many Claude or Codex accounts as you like. Each one stays signed in, shows how much allowance it has left, and can work at the same time as the others. When one runs out, carry on with the next. No more signing out and back in.
- **Group chats.** Put several agents on one job. They take turns, or talk freely until it's done.
- **Coordinator.** One agent keeps an eye on all your other chats, nudges stuck ones and tells you where things stand. A cheap model writes short notes so it stays fast.
- **Projects.** Give agents your folders and notes. They share a team memory.
- **Shared Chrome.** Agents can use your real Chrome tabs. Each one outlines its tab in its own colour, so you see who's doing what. Chrome asks to allow the link once, not every restart.
- **Built-in tools.** Browser, terminal and file panel next to the chat.
- **Plugins.** Add an MCP server to every agent in one click.
- **Your keys stay yours.** Nothing goes through Kapyari Labs servers.

## Screenshots

| Group chat | Chat |
|---|---|
| <img src="docs/group-chat.jpg" alt="Claude, ChatGPT, Gemini and Grok working together in a group chat" /> | <img src="docs/chat.jpg" alt="A chat with Claude" /> |

## Supported agents

| Coding agents (CLI) | API services | Local models |
|---|---|---|
| Claude Code, OpenAI Codex, Grok CLI, Gemini CLI, Qwen Code, OpenCode, GitHub Copilot CLI, Amp, Kimi CLI | OpenRouter, Groq, Google AI Studio, Mistral, Cerebras, GitHub Models, DeepSeek, any OpenAI-style API | Ollama, LM Studio |

You sign in to each agent with your own account or key.

## Get started

You need **Windows 10/11**, **[Node.js 24+](https://nodejs.org)** and **Google Chrome**.

```powershell
git clone https://github.com/KapyariLabs/agentdock.git
cd agentdock
npm start
```

Then open the link it prints (`http://127.0.0.1:17440/#...`).

### Desktop app (optional)

Needs the [.NET 9 SDK](https://dotnet.microsoft.com/download).

```powershell
dotnet publish desktop-shell -c Release -o desktop-app
desktop-app\AgentDock.exe
```

### Chrome extension (optional)

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick the `extension` folder.
3. In Chrome open `chrome://inspect/#remote-debugging` and turn remote debugging on (one time).
4. Press **Connect Chrome** in AgentDock and click **Allow**.

## Settings

Everything is set inside the app. To move where AgentDock installs extra CLIs, see [`.env.example`](.env.example).

Your chats and settings live in `.hub-state.json` next to the app. Keys you type live in `agents-extra.json`. Both stay on your PC and are ignored by git.

## Community and Pro editions

| | Community (this repo) | AgentDock Pro |
|---|---|---|
| Multi-agent chat, group chats, projects | ✅ | ✅ |
| Build it yourself | ✅ | |
| One-click Windows installer | | ✅ |
| Automatic updates | | ✅ |
| Phone app (Android) | | In testing |

Pro: coming soon at [kapyarilabs.com](https://kapyarilabs.com).

## Roadmap

- Mac and Linux support
- Installer and auto-update
- Phone app on Google Play
- More agents and plugins

Ideas welcome in [Issues](../../issues).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Found a security problem? See [SECURITY.md](SECURITY.md).

## Licence

AgentDock Community Edition is free software under the [GNU AGPL-3.0](LICENSE).
You can use, change and share it. If you share or host a changed copy, you must share your source code too.

© 2026 Kapyari Labs. Want to use AgentDock in a closed product? Ask us about a commercial licence at [kapyarilabs.com](https://kapyarilabs.com).

---

If AgentDock helps you, please ⭐ the repo. It helps other people find it.

AgentDock is not made by or linked to Anthropic, OpenAI, xAI, Google or any other AI company. Their names are used only to say which tools it works with.
