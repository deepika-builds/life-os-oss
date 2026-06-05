# Security Policy

## Reporting a vulnerability

Please report security vulnerabilities **privately**. Do **not** open a public
GitHub issue, pull request, or discussion for a security problem.

Instead, use GitHub's private vulnerability reporting:

1. Go to the **Security** tab of this repository.
2. Click **Report a vulnerability** to open a private advisory.

If private reporting is unavailable to you, email the maintainer at
**deepika@harmoniqlabs.in** with the details.

Please include:

- A description of the vulnerability and its impact.
- Steps to reproduce (proof of concept if possible).
- Affected version, commit, or deployment mode (self-hosted vs. hosted).

We aim to acknowledge reports within a few business days and will keep you
updated on remediation progress. Please give us a reasonable window to release a
fix before any public disclosure.

## Supported versions

Life-OS is pre-1.0 and under active development. Security fixes are applied to
the latest `main` branch only. We recommend self-hosters track `main` and update
regularly.

| Version | Supported |
| ------- | --------- |
| `main` (latest) | Yes |
| older commits / tags | No |

## Secrets and configuration

- **Secrets live only in environment variables, never in code.** API keys,
  tokens, and database credentials are read from the environment (see
  `.env.example`). Never hard-code a secret or commit one to the repository.
- `.env.local` and other `.env*` files are gitignored. Keep your real keys
  there and out of version control.
- If you suspect a secret has been committed, rotate it immediately and remove
  it from history.
- Provider error messages are sanitized before reaching clients via
  `lib/error-response.ts` so internal identifiers don't leak in production.
