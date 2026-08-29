# Petrus: a visual editor and simulator for Petri nets.

Petrus lets you draw, simulate, and inspect workflows defined as
[Petri nets](https://en.wikipedia.org/wiki/Petri_net). You model the *structure* of a
workflow — places, transitions, and arcs — on an interactive canvas, then fire
transitions to watch tokens flow, step backward and forward through history, and
export the net as JSON that execution engines can run.

## What you can do with Petrus?

1. Edit nets visually: add places, transitions, and arcs (normal, inhibitor, and read) with auto-layout, custom edge routing, and manual waypoints.
2. Organize large nets hierarchically with dot-path namespaces and compose them from reusable subnets referenced from other files.
3. Simulate token flow with full history: fire enabled transitions, step back and forward, and inspect markings in the state timeline.
4. Replay runtime histories and connect to a live [Temporal](https://temporal.io) worker to watch a running workflow move tokens in real time.
5. Collaborate in real time with remote cursors and full-snapshot sync.
6. Let coding agents edit and simulate nets through the built-in MCP server and WebSocket agent protocol.

## How to use it?

```bash
pnpm install
pnpm dev                # Standalone dev mode (no collab relay)
pnpm dev --host         # Expose on LAN + enable collab relay
```

Or open a net file directly from the terminal:

```bash
pnpm link --global      # once, to put `petrus` on your PATH
petrus examples/sample-net.json
petrus --no-open path/to/net.json   # start without opening the browser
```

Net files use a flat JSON format (`fileVersion: "2"`). Nets edited here can be executed by
[petrus-engine](https://pypi.org/project/petrus-engine/), an embedded Petri net
workflow engine for Python that shares the same schema.

## MCP server

`server/mcp.mjs` exposes Petrus tools (inspect, mutate, simulate, trace, screenshot,
open file, and export JSON) over stdio and auto-starts Petrus if the bridge is not already up.
On startup it will:

- try `ws://localhost:5173/ws/agent`
- fall back to `ws://127.0.0.1:5173/ws/agent`
- if neither responds, spawn `pnpm dev --host` and retry

Override the bridge URL with `PETRUS_AGENT_URL` if needed.

## Commands

```bash
pnpm dev                # Vite dev server
pnpm build              # tsc -b && vite build
pnpm lint               # ESLint
pnpm exec tsc -b        # Type-check only
pnpm test:unit          # Run node/unit tests (project-wide)
pnpm test:ui            # Run UI tests
pnpm test:server        # Agent relay + MCP server tests
pnpm test:playwright    # Playwright browser integration tests
pnpm collab             # Collaboration relay server (port 4567)
```

## Thank you to Routable

[Routable](https://routable.com) sponsored the development of this tool.
Working at [Routable](https://routable.com) is an awesome experience, with a developer-first culture that fosters innovation and growth.
If you're interested in joining a dynamic team, [check out our job opportunities here](https://routable.com/careers/)!

## Authors

- Henrique Bastos <henrique@bastos.net>
