# Contributing to OpenTV

Check [existing issues](https://github.com/nexu-io/opendesign-tv/issues) before
opening a bug or proposing a feature. Discuss larger changes there first.
For sensitive issues follow [the security policy](SECURITY.md). Please
observe the [code of conduct](CODE_OF_CONDUCT.md).

Fork the repository and create a topic branch from the latest main.
Use Node.js 22.19 or newer, npm, FFmpeg and ffprobe. See [the README](README.md)
for local development and [desktop setup](desktop/README.md) for packaging.

```sh
npm ci --include=optional
npm run typecheck
npm run lint:ui
npm run build
node --experimental-strip-types --test tests/tracert-tracking.test.ts tests/router-spa.test.ts tests/unit.test.ts tests/mcp-agent.test.ts
npm run storage:check
npm run templates:check
```

Add a regression test for a fix. Use offline fixtures and synthetic data.
Follow [repository guidance](AGENTS.md), including the tracking documentation
requirements. Keep generated installers, credentials and personal data out
of commits. Check the redistribution rights of any new media or dependencies.

Open a focused pull request against main. Explain the user impact and include
validation results, any skipped checks, and sanitized screenshots for UI work.
Wait for review and checks on the latest commit before merging.
