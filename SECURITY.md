# Security policy

## Reporting a vulnerability

Please report security problems privately, not in a public issue or pull request:

- Use GitHub's **private vulnerability reporting** (the "Report a vulnerability" button on the repository's Security tab).

Include what you found, how to reproduce it, and what it could affect. This is a personal project maintained in spare
time, so there is no guaranteed response time, but reports are read and taken seriously.

## What is in scope

- Secrets, keys or personal data committed to the repository (including its history)
- Flaws in the services in `services/` that could expose data or run code for a remote party
- Weaknesses in the Docker Compose setup or helper scripts in `tools/`

## Things to know

- **Paper trading only.** Nothing here places real orders, and nothing is investment advice.
- **Local by design.** Every service binds to this computer only (`BIND_HOST`). The portfolio service has no authentication because of
  that; do not publish its port beyond this computer without adding authentication first.
- **Secrets** live in `docker/secrets/` (gitignored). If you ever find a real credential in this repository, report it
  privately so it can be rotated.
