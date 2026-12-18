<div align="center">
  <h1>Agent Command Center</h1>
  <p>One workspace to build, evaluate, deploy, and monitor your agent fleet.</p>

  <p>
    <a href="#get-started">Get started</a> &nbsp;&nbsp;|&nbsp;&nbsp;
    <a href="#what-it-covers">What it covers</a> &nbsp;&nbsp;|&nbsp;&nbsp;
    <a href="#current-limitations">Limitations</a> &nbsp;&nbsp;|&nbsp;&nbsp;
    <a href="#develop-locally">Develop locally</a> &nbsp;&nbsp;|&nbsp;&nbsp;
    <a href="https://google.github.io/agents-cli/guide/command-center/">Docs</a> &nbsp;&nbsp;|&nbsp;&nbsp;
    <a href="https://github.com/google/adk-web/issues/new?labels=v2-alpha">Issues</a>
  </p>
</div>

---

<!-- RELEASE-CHANNEL: START -->
> **Alpha:** Agent Command Center is under active development and may have breaking changes. See the [Command Center guide](https://google.github.io/agents-cli/guide/command-center/) for full documentation.
<!-- RELEASE-CHANNEL: END -->

Agent Command Center is the visual workspace for [Agents CLI](https://github.com/google/agents-cli/tree/v2), bringing local development and deployed Google Cloud agents into one interface with first-class [ADK](https://adk.dev/) support. Every action runs through the same Agents CLI backend you use from a terminal or coding agent.

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/command-center-v2-alpha-dark.gif" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/command-center-v2-alpha-light.gif" />
    <img src="./assets/command-center-v2-alpha-light.gif" alt="Agent Command Center walkthrough showing Fleet overview, Playground, Evaluations, Deployments, and Traces" width="100%" />
  </picture>
</div>

## Get started

**Prerequisites**: Python 3.11+, [uv](https://docs.astral.sh/uv/getting-started/installation/), and [Node.js](https://nodejs.org/en/download) (optional, for coding-agent skill updates via `setup`).

Run Agent Command Center from an ADK or `agents-cli` project directory, a parent workspace folder (`ui <dir>`), or any directory to view deployed Google Cloud agents, without modifying your environment:

```bash
uvx 'google-agents-cli>=2.0.0a0' ui
```

To install the alpha CLI and bundled coding-agent skills persistently:

```bash
uvx 'google-agents-cli>=2.0.0a0' setup
agents-cli ui
```

If `google-agents-cli` 1.x is already installed via `uv tool`, upgrade with `uv tool install --force 'google-agents-cli>=2.0.0a0'` and run `agents-cli setup` to update skills before launching `agents-cli ui`.

- **`--playground`**: Open interactive chat directly for a single agent (default for supported ADK runtimes: Python, Go, Java, Kotlin, and TypeScript; launching from a workspace folder opens Fleet overview).
- **Cloud fleet access**: Run `gcloud auth application-default login` to connect your Google Cloud project through local Application Default Credentials (ADC) with no extra cloud setup.

## What it covers

- **Fleet and workspace views**: View local workspaces and deployed Google Cloud agents side by side.
- **Build and debug**: Chat in Playground, inspect tool calls and session state, open ATIF 2.0 traces with per-step token and cost breakdowns, and turn a failing trace into an eval case.
- **Evaluate**: Run eval sets, compare candidate runs across prompt, model, or config changes, and inspect case-level verdicts.
- **Deploy and monitor**: Deploy to Agent Runtime and Cloud Run, track deployments, Cloud Trace waterfalls, Cloud Logging, and spend, and add panels through Agents CLI extensions.

<!-- ALPHA-STATUS: START -->

## Current limitations

- **Local hub only**: The hub listens on loopback address `127.0.0.1:8090` without shared team hosting yet.
- **Language support**: ADK Python and ADK Go are supported end to end. Experimental Java, Kotlin, and TypeScript templates also support local Playground and Cloud Run deploy.

<!-- ALPHA-STATUS: END -->

## Develop locally

**Prerequisites**: Node.js 24 (see `.nvmrc`) and `npm`.

```bash
npm ci
npm run dev
```

Start the Agents CLI hub backend on port `8090` (`agents-cli hub serve`) to connect to live agents, or run with `VITE_HUB_TRANSPORT=fixture npm run dev` for offline fixtures. Run `npm run check` to run lint, build, and test checks locally.

## Feedback and contributing

- **UI bugs and feature requests**: [Open an alpha issue](https://github.com/google/adk-web/issues/new?labels=v2-alpha) on GitHub and include the output of `agents-cli info`.
- **CLI, hub, eval, or deploy bugs**: File an issue in the [Agents CLI repository](https://github.com/google/agents-cli/issues/new?labels=v2-alpha).
- **Contributing**: Pull requests are not currently accepted. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

This project is licensed under the Apache 2.0 License. See [LICENSE](LICENSE) for details.

## Preview

This feature is subject to the "Pre-GA Offerings Terms" in the General Service Terms section of the [Service Specific Terms](https://cloud.google.com/terms/service-terms#1). Pre-GA features are available "as is" and might have limited support. See the [launch stage descriptions](https://cloud.google.com/products?hl=en#product-launch-stages) for details.

<!-- v2 -->
