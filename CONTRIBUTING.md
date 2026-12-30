# Contributing

Thanks for looking. This is a personal project, so response times vary, but issues and pull requests are welcome.

## Ground rules

- **Never commit secrets.** No keys, tokens, passwords, real hostnames, IPs or personal paths in code, docs, tests,
  commit messages or issues. Use placeholders. Real values live in `docker/secrets/` and `.env.local` (both gitignored).
- **Paper trading only.** Changes must not add real-order execution.
- Keep changes small and tested. Logic lives in pure modules with tests; run the service's type check, lint and tests
  before opening a pull request.

## Setup

```powershell
.\scripts\setup-hooks.ps1      # installs the git hooks (secret and privacy checks, lint ratchet); use setup-hooks.sh on Unix
```

Then follow the [README quick start](README.md#quick-start) and the [portfolio app guide](docs/PORTFOLIO-APP.md).
Agent and tooling guidance (commands, conventions, Windows notes) is in [AGENTS.md](AGENTS.md).

## Pull requests

1. Branch from `main`, make the change, and add or update tests.
2. Run, from the service you changed: `npx tsc --noEmit -p .`, `npm run lint`, `npm test`.
3. Describe what changed and why. GitHub Actions are off for this repository; the workflow files are manual-only, so
   run the checks locally before opening a pull request.
