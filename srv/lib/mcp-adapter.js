/**
 * MCP Protocol Adapter (SSE Transport)
 * 
 * Implements the Model Context Protocol server specification:
 *   https://modelcontextprotocol.io/docs/concepts/transports#server-sent-events-sse
 * 
 * Transport: HTTP + SSE (Server-Sent Events)
 *   - GET  /mcp/sse      -> SSE stream for server-to-client messages
 *   - POST /mcp/messages  -> Client-to-server JSON-RPC messages
 * 
 * The adapter translates between MCP protocol and CAP CDS actions:
 *   MCP tools/call -> CDS srv.send('actionName', { input: ... })
 * 
 * This runs as Express middleware mounted on the CDS server,
 * deployed to BTP Cloud Foundry alongside the CDS service.
 */

const crypto = require('crypto');
const { MCP_TOOLS } = require('./mcp-tools');

const MCP_VERSION = '2024-11-05';
const SERVER_INFO = {
  name: 'sap-btp-p2p-mcp-server',
  version: '1.0.0'
};

/**
 * Active SSE sessions. Each Glean agent connection gets a session.
 * Key: sessionId, Value: { res (SSE response), createdAt }
 */
const sessions = new Map();

/**
 * Mount MCP endpoints onto an Express app.
 * Called from server.js after CDS bootstrap.
 * 
 * @param {Express.Application} app - Express app
 * @param {cds.Service} srv - The CDS ProcurementService instance
 */
function mountMCP(app, srv) {

  // ─── SSE Endpoint (server -> client) ───────────
  // Glean connects here first. We send an initial endpoint event
  // telling Glean where to POST messages, then keep the stream
  // open for server-to-client notifications.
  app.get('/mcp/sse', (req, res) => {
    const sessionId = crypto.randomUUID();

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no'
    });

    // MCP spec: first event must be 'endpoint' with the message URL
    const messageUrl = `/mcp/messages?sessionId=${sessionId}`;
    sendSSE(res, 'endpoint', messageUrl);

    sessions.set(sessionId, { res, createdAt: Date.now() });
    console.log(`[MCP] SSE session opened: ${sessionId}`);

    req.on('close', () => {
      sessions.delete(sessionId);
      console.log(`[MCP] SSE session closed: ${sessionId}`);
    });

    // Keep-alive ping every 30s to prevent proxy/CF timeouts
    const keepAlive = setInterval(() => {
      if (sessions.has(sessionId)) {
        res.write(': keepalive\n\n');
      } else {
        clearInterval(keepAlive);
      }
    }, 30000);

    req.on('close', () => clearInterval(keepAlive));
  });


  // ─── Message Endpoint (client -> server) ───────
  // Glean POSTs JSON-RPC requests here. We process them
  // and send the response back via the SSE stream.
  app.post('/mcp/messages', async (req, res) => {
    const sessionId = req.query.sessionId;
    const session = sessions.get(sessionId);

    if (!session) {
      return res.status(400).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Invalid or expired session. Reconnect to /mcp/sse.' },
        id: req.body?.id || null
      });
    }

    const { method, params, id } = req.body;

    // Acknowledge receipt immediately (HTTP 202)
    res.status(202).json({ status: 'accepted' });

    // Process the JSON-RPC request and send result via SSE
    try {
      const result = await handleMCPRequest(method, params, srv);
      sendSSE(session.res, 'message', {
        jsonrpc: '2.0',
        result,
        id
      });
    } catch (error) {
      console.error(`[MCP] Error handling ${method}:`, error.message);
      sendSSE(session.res, 'message', {
        jsonrpc: '2.0',
        error: {
          code: error.code || -32603,
          message: error.message
        },
        id
      });
    }
  });

  console.log('[MCP] Endpoints mounted: GET /mcp/sse, POST /mcp/messages');
}


/**
 * Route MCP JSON-RPC methods to handlers.
 */
async function handleMCPRequest(method, params, srv) {
  switch (method) {

    // ─── Lifecycle ─────────────────────────
    case 'initialize':
      return {
        protocolVersion: MCP_VERSION,
        capabilities: {
          tools: {}   // We support the tools capability
        },
        serverInfo: SERVER_INFO
      };

    case 'notifications/initialized':
      // Client ack, no response needed but we return empty for consistency
      return {};

    case 'ping':
      return {};

    // ─── Tool Discovery ───────────────────
    case 'tools/list':
      return { tools: MCP_TOOLS };

    // ─── Tool Execution ───────────────────
    case 'tools/call':
      return await executeToolCall(params, srv);

    default:
      const err = new Error(`Method not found: ${method}`);
      err.code = -32601;
      throw err;
  }
}


/**
 * Execute a tool call by routing to the corresponding CDS action.
 * 
 * MCP tools/call params: { name: string, arguments: object }
 * CDS action call:       srv.send(name, { input: arguments })
 */
async function executeToolCall(params, srv) {
  const { name, arguments: args } = params;

  // Validate tool exists
  const toolDef = MCP_TOOLS.find(t => t.name === name);
  if (!toolDef) {
    const err = new Error(`Unknown tool: ${name}`);
    err.code = -32602;
    throw err;
  }

  console.log(`[MCP] Executing tool: ${name}`, JSON.stringify(args).substring(0, 200));

  try {
    // Route to CDS action handler
    // CDS actions expect { input: { ...params } }
    const result = await srv.send(name, { input: args || {} });

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(result, null, 2)
        }
      ]
    };
  } catch (error) {
    console.error(`[MCP] Tool execution failed: ${name}`, error.message);

    // Return error as tool result (not protocol error)
    // This lets Glean display a meaningful message to the user
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            error: true,
            tool: name,
            message: error.message
          })
        }
      ],
      isError: true
    };
  }
}


/**
 * Send an SSE event to the client.
 */
function sendSSE(res, event, data) {
  const payload = typeof data === 'string' ? data : JSON.stringify(data);
  res.write(`event: ${event}\ndata: ${payload}\n\n`);
}


module.exports = { mountMCP };
