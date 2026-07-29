# Petrus

Visual editor and simulator for Petri nets, designed to model financial workflows. The same net schemas can be executed by a backend as Temporal workflows.

## Commands

```bash
pnpm test               # Full gate: lint + build + test:all
pnpm dev                # Vite dev server (includes agent WS relay)
pnpm dev:ngrok          # Dev server exposed via ngrok
pnpm build              # tsc -b && vite build
pnpm lint               # ESLint
pnpm exec tsc -b        # Type-check only
pnpm test:unit          # Node/unit tests
pnpm test:ui            # Vitest UI tests
pnpm test:server        # Agent relay + MCP server tests
pnpm test:playwright    # Playwright browser integration tests
pnpm collab             # Collaboration relay server (port 4567)
node bin/petrus.mjs <file>  # Start dev server and open a net file
petrus <file>              # Same, after `pnpm link --global` (see below)
```

### Installing the `petrus` CLI

```bash
cd path/to/petrus
pnpm link --global
```

This symlinks `petrus` to your PATH (e.g. `/opt/homebrew/bin/petrus`). It points at the dev checkout, so changes to `bin/petrus.mjs` take effect immediately. Then:

```bash
petrus examples/sample-net.json
petrus --no-open path/to/net.json   # start without opening browser
```

## Verification

- Default verification gate: `pnpm test`
- Fast iteration for editor/rendering changes: `pnpm exec tsc -b && pnpm build`

## Tech stack

- React 19 + TypeScript 5.9
- React Flow v12 for canvas rendering/interactions
- Zustand store split under `src/store/`
- Dagre for auto-layout
- Monaco for JSON side panel
- WebSocket relay (`ws`) for collaboration and agent protocol
- Playwright for browser integration tests
- html-to-image for canvas screenshots
- MCP SDK for agent tool server
- Vite 7

## Project shape

### Main runtime layers

- `src/App.tsx`
  - boots the app
  - wires React Flow events
  - handles shortcuts, drag gestures, connection gestures
  - derives rendered nodes/edges from store state
- `src/store/`
  - `domain/schema/` — schema + view-state editing actions
  - `domain/runtime/` — simulation, replay, live Temporal polling
  - `domain/collab/` — remote snapshots + peer status
  - `app/session/` — autosave, file snapshots, persistence
  - `ui/` — theme, selection, shortcuts modal, debug overlay
- `src/utils/`
  - `toReactFlow.ts` — schema/view/runtime → nodes/edges
  - `netpath.ts` — nested-schema tree ops
  - `edgeRouting.ts` — routed edges around obstacles
  - `fileIO.ts`, `flatFormat.ts`, `flatRead.ts` — file formats and refs
- `src/agent/`
  - `Provider.tsx` — React component: WS connection, store subscriptions, highlight dispatch
  - `host.ts` — protocol handler (inspect, mutate, simulate, trace, undo/redo, open file)
  - `protocol.ts` — typed message envelope, parser, serializer
  - `storeAdapter.ts` — maps Zustand NetStore → AgentHostOptions
  - `agentHighlights.ts` — node highlight colors/state
  - `canvasCapture.ts` — screenshot via html-to-image
  - `mutationOps.ts` / `mutationExecutor.ts` — preview + apply pipeline
  - `mutationAffected.ts` — computes affected nodes for highlights
  - 15 tools (inspect, mutate, undo/redo, simulate, trace, screenshot, open file)
- `server/mcp.mjs`
  - MCP server exposing Petrus tools over stdio (connects to Vite WS relay)
- `server/openFileEndpoint.mjs`
  - HTTP endpoint for CLI/MCP file opening (`GET`/`POST /__petrus/open-file`)
- `server/collab.mjs`
  - minimal relay for collaboration
- `bin/petrus.mjs`
  - CLI entry point: `petrus <file>` starts dev server with a net file
- `vite.config.ts`
  - `openFileEndpoint()` plugin — serves initial file via HTTP
  - `agentRelay()` plugin — WebSocket relay on `/ws/agent`

## Core data model

### NetSchema

Source-of-truth net definition:
- `name`
- `version?`
- `places`
- `transitions`
- `arcs`
- `subnets`
- `ref?` for referenced subnets

### ArcDef

Object form, not tuple form:

```ts
{ source, target, weight?, kind?, metadata? }
```

Arc kinds:
- `normal`
- `inhibitor`
- `read`

### ViewState

Canvas/UI state stored separately from schema:
- `layout`
- `zoom`, `pan`
- `annotations`
- `arcWaypoints`

### NetState / RuntimeState

- `NetState` = simulation history + current cursor
- `RuntimeState` = Temporal/runtime payload normalized for the UI

### File formats

- reads and writes the v2 flat format only
- saved-state import/export uses schema hashes for compatibility checks

## Modes

- `edit` — authoring mode
- `replay` — loaded runtime history, read-only for schema edits
- `live` — Temporal-connected playback, read-only and polled

App code generally treats `mode !== "edit"` as read-only for authoring.

## Most important invariants

- Node geometry must stay in sync across:
  - `src/utils/toReactFlow.ts`
  - `src/utils/edgeRouting.ts`
  - `src/utils/alignSnap.ts`
- Undo/redo flows through `withHistory()` in `src/store/shared/index.ts`
- Collaboration disables history accumulation
- Drag-time layout updates use `updateLayout()`; history snapshot happens on `commitLayout()`
- Root `viewState.layout` and `refViewStates` are separate
- Save strips resolved refs back to `{ ref: ... }`
- Waypoints live in `viewState.arcWaypoints`, so rename/delete/reconnect flows must keep them in sync

## Key UX/features

- hierarchical subnets via dot-path IDs
- namespace group boxes generated from dotted names
- ref-net nodes for reusable subnet references
- custom edge routing with manual waypoints
- state inspector + timeline
- collaboration with remote cursors + full-snapshot sync
- Temporal connect/live replay
- Catppuccin-based theme system

## Keyboard shortcuts

| Key | Action |
|---|---|
| `P` / `T` / `N` | Add place / transition / note |
| `L` | Auto-layout |
| `D` | Cycle theme |
| `?` | Toggle shortcuts modal |
| `[` / `]` | Step back / forward |
| `Cmd+N` / `Cmd+O` / `Cmd+S` | New / Open / Save |
| `Cmd+Z` / `Cmd+Shift+Z` | Undo / Redo |
| `Backspace` / `Delete` | Delete selected node / arc / waypoint |
| `Escape` | Clear selection / close shortcut modal |
| Hold `Cmd`/`Ctrl` while dragging | Alignment snap |

## Testing shape

Strongest coverage:
- schema/tree ops, simulation rules, edge routing, flat format conversion
- Temporal normalization, collaboration relay
- agent protocol parsing + validation (unit)
- agent host request handling (unit)
- mutation ops + executor (unit)
- MCP server tool calls + scenarios (real WS)
- **Playwright browser integration** — live agent round-trips through headless Chrome

Weaker coverage:
- full drag/render interactions
- `App.test.tsx` is shallow and heavily mocked
- screenshot is browser-only (tested for error paths only in Node)
