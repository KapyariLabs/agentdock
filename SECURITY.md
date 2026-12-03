# Security

## Reporting a problem

Please don't open a public issue for security problems.
Use GitHub's **Report a vulnerability** button (Security tab of this repository).

We'll reply within 7 days and tell you when it's fixed.

## How AgentDock keeps you safe

- The hub only listens on `127.0.0.1`, checks the `Host` header, and needs a random token for its API.
- API keys you type in stay in `agents-extra.json` on your PC. They are never sent to Kapyari Labs.
- Agents see your Chrome only after you press **Connect Chrome** and Chrome asks you to allow it.
- Passwords are never read or copied. Password fields are hidden from agents.

## Supported versions

Only the latest release gets security fixes.
