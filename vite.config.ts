import path from 'path'
import { createRequire } from 'module'
import { execFileSync, spawn, type ChildProcess } from 'child_process'
import { defineConfig, type Plugin } from 'vitest/config'
import react from '@vitejs/plugin-react'

const require = createRequire(import.meta.url)
const dagrePkgDir = path.dirname(require.resolve('@dagrejs/dagre/package.json'))
const collabEnabledForDev = process.argv.some((arg) => arg === '--host' || arg.startsWith('--host='))
const collabClientEnabled = process.argv.includes('build') ? true : collabEnabledForDev

function collabServer(): Plugin {
  let proc: ChildProcess | null = null
  return {
    name: 'collab-server',
    apply: 'serve',
    configureServer(server) {
      if (!server.config.server.host) return

      proc = spawn('node', [path.resolve(__dirname, 'server/collab.mjs')], {
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      proc.stdout?.on('data', (d: Buffer) => {
        for (const line of d.toString().split('\n')) {
          if (line.trim()) console.log(`[collab] ${line}`)
        }
      })
      proc.stderr?.on('data', (d: Buffer) => {
        for (const line of d.toString().split('\n')) {
          if (line.trim()) console.error(`[collab] ${line}`)
        }
      })
      proc.on('error', (err) => console.error('[collab]', err.message))
    },
    buildEnd() {
      proc?.kill()
      proc = null
    },
  }
}

/**
 * Serve a net file to the browser on startup (via PETRUS_OPEN_FILE env)
 * or on-demand via POST to /__petrus/open-file.
 */
function openFileEndpoint(): Plugin {
  return {
    name: 'open-file-endpoint',
    apply: 'serve',
    configureServer(server) {
      const { attachOpenFileEndpoint } = require('./server/openFileEndpoint.mjs')
      if (server.httpServer) {
        attachOpenFileEndpoint(server.httpServer, process.env.PETRUS_OPEN_FILE || null, process.env.PETRUS_SOURCE_URL || null)
      }
    },
  }
}

/**
 * Agent WebSocket relay.
 * Upgrades connections on /ws/agent to WebSocket, relays JSON messages
 * between clients (browser AgentProvider ↔ MCP server / pi tools).
 */
function agentRelay(): Plugin {
  return {
    name: 'agent-relay',
    apply: 'serve',
    configureServer(server) {
       
      const { WebSocketServer } = require('ws')
      const wss = new WebSocketServer({ noServer: true })
      let nextId = 1
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const clients = new Map<any, string>()
      const requestTimings = new Map<string, number>()

      function relayPerfLog(label: string, data: Record<string, unknown>) {
        const ts = new Date().toISOString()
         
        console.log(`[petrus-relay-perf] ${ts} ${label}`, JSON.stringify(data))
      }

      function broadcastClientCount() {
        const msg = JSON.stringify({ type: 'client_count', count: clients.size })
        for (const [client] of clients) {
          if (client.readyState === 1) client.send(msg)
        }
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      wss.on('connection', (ws: any) => {
        const clientId = String(nextId++)
        clients.set(ws, clientId)
        ws.send(JSON.stringify({ type: 'welcome', clientId }))
        broadcastClientCount()

        ws.on('message', (raw: Buffer) => {
          let msg: Record<string, unknown>
          try { msg = JSON.parse(String(raw)) } catch { return }
          if (typeof msg !== 'object' || msg === null || Array.isArray(msg)) return
          msg.clientId = clientId

          // Track request/response timing through the relay
          if (msg.protocol === 'petrus-agent') {
            if (msg.kind === 'request' && typeof msg.requestId === 'string') {
              requestTimings.set(msg.requestId, performance.now())
              relayPerfLog('relay-forward-request', { requestId: msg.requestId, action: msg.action, from: clientId })
            } else if (msg.kind === 'response' && typeof msg.requestId === 'string') {
              const start = requestTimings.get(msg.requestId)
              if (start !== undefined) {
                requestTimings.delete(msg.requestId)
                relayPerfLog('relay-forward-response', {
                  requestId: msg.requestId,
                  action: msg.action,
                  ok: msg.ok,
                  relayRoundtripMs: +(performance.now() - start).toFixed(1),
                  from: clientId,
                  to: msg.targetClientId,
                })
              }
            }
          }

          const out = JSON.stringify(msg)

          if (msg.targetClientId) {
            for (const [client, id] of clients) {
              if (id === msg.targetClientId && client.readyState === 1) {
                client.send(out)
                break
              }
            }
            return
          }
          for (const [client] of clients) {
            if (client !== ws && client.readyState === 1) client.send(out)
          }
        })

        ws.on('error', () => {})
        ws.on('close', () => {
          clients.delete(ws)
          const out = JSON.stringify({ type: 'leave', clientId })
          for (const [client] of clients) {
            if (client.readyState === 1) client.send(out)
          }
          broadcastClientCount()
        })
      })

      // Register upgrade handler after Vite's own HMR WebSocket.
      // Vite's HMR uses a path check internally, so non-HMR paths fall through.
      server.httpServer?.on('upgrade', (req: import('http').IncomingMessage, socket: import('stream').Duplex, head: Buffer) => {
        if (req.url === '/ws/agent') {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          wss.handleUpgrade(req, socket as any, head, (ws: any) => {
            wss.emit('connection', ws, req)
          })
        }
      })


    },
  }
}

function ngrokTunnel(): Plugin {
  let proc: ChildProcess | null = null
  return {
    name: 'ngrok-tunnel',
    apply: 'serve',
    configureServer(server) {
      if (!process.env.NGROK) return

      // Check ngrok is installed
      try {
        execFileSync('ngrok', ['version'], { stdio: 'ignore' })
      } catch {
        console.error('\n  ngrok is not installed. Run:\n\n    brew install ngrok\n')
        process.exit(1)
      }

      // Wait for Vite to resolve its port, then spawn ngrok
      server.httpServer?.once('listening', () => {
        const addr = server.httpServer?.address()
        const port = typeof addr === 'object' && addr ? addr.port : 5173
        proc = spawn('ngrok', ['http', '--log', 'stdout', '--log-format', 'term', String(port)], {
          stdio: ['ignore', 'pipe', 'pipe'],
        })
        proc.stdout?.on('data', (d: Buffer) => {
          for (const line of d.toString().split('\n')) {
            if (line.trim()) console.log(`[ngrok] ${line}`)
          }
        })
        proc.stderr?.on('data', (d: Buffer) => {
          for (const line of d.toString().split('\n')) {
            if (line.trim()) console.error(`[ngrok] ${line}`)
          }
        })
        proc.on('error', (err) => console.error('[ngrok]', err.message))
      })
    },
    buildEnd() {
      proc?.kill()
      proc = null
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), openFileEndpoint(), agentRelay(), collabServer(), ngrokTunnel()],
  define: {
    'import.meta.env.VITE_COLLAB_ENABLED': JSON.stringify(collabClientEnabled),
  },
  publicDir: 'examples',
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
      },
    },
  },
  resolve: {
    alias: {
      // The ESM build of dagre is broken (uses require() internally),
      // so force the CJS build which Vite's esbuild can properly transform.
      '@dagrejs/dagre': path.join(dagrePkgDir, 'dist/dagre.cjs.js'),
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: './tests/ui/setup.ts',
    include: ['tests/ui/**/*.test.ts', 'tests/ui/**/*.test.tsx'],
  },
  server: {
    allowedHosts: true,
    proxy: {
      '/temporal': {
        target: 'http://localhost:7243',
        rewrite: (proxyPath) => proxyPath.replace(/^\/temporal/, ''),
        changeOrigin: true,
      },
      ...(collabEnabledForDev
        ? {
            '/collab-ws': {
              target: 'ws://localhost:4567',
              ws: true,
              rewriteWsOrigin: true,
            },
          }
        : {}),
    },
  },
})
