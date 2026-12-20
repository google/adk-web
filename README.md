# Agent Development Kit Web UI (ADK WEB)

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![r/agentdevelopmentkit](https://img.shields.io/badge/Reddit-r%2Fagentdevelopmentkit-FF4500?style=flat&logo=reddit&logoColor=white)](https://www.reddit.com/r/agentdevelopmentkit/)

> [!NOTE]
> **Introducing Agent Command Center (2.0 alpha)** on the [`v2` branch](https://github.com/google/adk-web/tree/v2): the visual workspace for your local and deployed agents, powered by [Agents CLI](https://github.com/google/agents-cli). Try it locally with `uvx 'google-agents-cli>=2.0.0a0' ui`, or read the [Command Center guide](https://google.github.io/agents-cli/guide/command-center/).

<html>
    <h2 align="center">
      <img src="https://raw.githubusercontent.com/google/adk-python/main/assets/agent-development-kit.png" width="256"/>
    </h2>
    <h3 align="center">
      Agent Development Kit Web is the built-in developer UI that integrated with Google Agent Development Kit for easier agent development and debug.
    </h3>
    <h3 align="center">
      Important Links:
      <a href="https://google.github.io/adk-docs/">Docs</a> &
      <a href="https://github.com/google/adk-samples">Samples</a>.
    </h3>
</html>

Agent Development Kit (ADK) is a flexible and modular framework for developing and deploying AI agents. While optimized for Gemini and the Google ecosystem, ADK is model-agnostic, deployment-agnostic, and is built for compatibility with other frameworks. ADK was designed to make agent development feel more like software development, to make it easier for developers to create, deploy, and orchestrate agentic architectures that range from simple tasks to complex workflows.

ADK web is the built-in dev UI that comes along with adk for easier development and debug.

## ✨ Prerequisites

- **Install [npm](https://docs.npmjs.com/downloading-and-installing-node-js-and-npm)**

- **Install [Node.js](https://nodejs.org/en)**

- **Install [Angular CLI](https://angular.dev/tools/cli)**

- **Install [google-adk (Python)](https://github.com/google/adk-python)**

- **Install [google-adk (Java)](https://github.com/google/adk-java/)**

- **Clone [adk-web (this repo)](https://github.com/google/adk-web/)**

- **Prepare at least one ADK agent** (for example, create one with `adk create` or clone [adk-samples](https://github.com/google/adk-samples))

## 🚀 Running adk web

To be able to run `adk web`, follow the steps from the root of your local
adk-web folder:

### Install dependencies

```bash
npm install
```

### Run adk web

```bash
npm run serve
```

### Run adk api web server

In another terminal, navigate to the **parent directory containing your ADK agent folders** (not the `adk-web` repository root, which contains no agents) and run:

```bash
cd /path/to/your-agents-parent-dir
adk web
```

The dev server proxies API calls through to the backend, so from the browser's
point of view everything is same-origin. `--allow_origins` and
`--host=0.0.0.0` are no longer needed.

#### Custom frontend and backend ports

Each side picks its own port. Tell the dev server where the backend is with
`ADK_BACKEND`, and pass `--port` through to `ng serve` for the frontend:

```bash
adk web --port 9000                                              # backend
ADK_BACKEND=http://127.0.0.1:9000 npm run serve -- --port 5555   # frontend
```

The backend never needs to know the frontend's port. `ADK_BACKEND` accepts any
URL, including a remote host (`ADK_BACKEND=http://my-workstation:8000`); a
backend reachable from another machine still needs `--host 0.0.0.0`. Restart
`npm run serve` after changing `ADK_BACKEND`, since the proxy configuration is
read once at startup.

Do not pass `--url_prefix` in this two-process setup — the prefix would not
match the dev server's proxy routes. Reverse-proxy prefixes are exercised by
the backend's own tests instead.

If you see `adk command not found`, then be sure to install `google-adk` (or remember to activate your virtual environment if you are using one)

If the UI shows `Failed to load agents` or `500 Internal Server Error` for `/list-apps`, make sure `adk web` is running in a directory containing at least one valid agent folder and that `ADK_BACKEND` matches the backend port if it is not `8000`.

### Happy development

Go to `localhost:4200` and start developing!

## Screenshots

### Events

<img width="2548" height="1378" alt="adk-web-events" src="https://github.com/user-attachments/assets/dc2002e4-6d2d-4b84-9d7d-3c482e8d9391" />

### Tracing

<img width="2510" height="1377" alt="adk-web-tracing" src="https://github.com/user-attachments/assets/23a93480-334c-483a-828a-05b0f6117022" />

### Artifacts

<img width="2530" height="1397" alt="adk-web-artifact" src="https://github.com/user-attachments/assets/aacb0866-dbb2-47e4-842c-13f27146c912" />

### Evaluations


<img width="2536" height="777" alt="adk-web-eval-2" src="https://github.com/user-attachments/assets/fb5f97e7-8bcc-4512-8b8e-a1123ee78c8e" />

### And more!

## 🤝 Contributing

We welcome contributions from the community! Whether it's bug reports, feature requests, documentation improvements, or code contributions, please see our

- [General contribution guideline and flow](https://google.github.io/adk-docs/contributing-guide/#questions).

### Testing quirks

The tests in this repo also run in Google's internal test environment, so
testing code must follow a few rules:

- `initTestBed()` from `./src/app/testing/utils.ts` must be called before `TestBed.configureTestingModule()`

## 📄 License

This project is licensed under the Apache 2.0 License - see the [LICENSE](LICENSE) file for details.

## Preview

This feature is subject to the "Pre-GA Offerings Terms" in the General Service Terms section of the [Service Specific Terms](https://cloud.google.com/terms/service-terms#1). Pre-GA features are available "as is" and might have limited support. For more information, see the [launch stage descriptions](https://cloud.google.com/products?hl=en#product-launch-stages).

---

*Happy Agent Building!*

