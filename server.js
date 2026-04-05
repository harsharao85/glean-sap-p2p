const cds = require('@sap/cds');
const path = require('path');
const { mountMCP } = require('./srv/lib/mcp-adapter');

// Force dummy auth - no XSUAA on trial account
cds.env.requires.auth = { kind: 'dummy' };

cds.on('bootstrap', (app) => {
  const express = require('express');
  app.use('/mcp', express.json());
});

cds.on('served', async (services) => {
  const srv = services['ProcurementService'];
  if (!srv) {
    console.error('[MCP] ProcurementService not found. MCP adapter not mounted.');
    return;
  }
  mountMCP(cds.app, srv);
  const baseURL = getBaseURL();
  console.log('[MCP] Server ready. Connect Glean agent to:');
  console.log('[MCP]   SSE endpoint: ' + baseURL + '/mcp/sse');
  console.log('[MCP]   CDS service:  ' + baseURL + '/api/p2p');
  console.log('[MCP]   UI:           ' + baseURL + '/');
});

function getBaseURL() {
  if (process.env.VCAP_APPLICATION) {
    const vcap = JSON.parse(process.env.VCAP_APPLICATION);
    if (vcap.application_uris && vcap.application_uris.length > 0) {
      return 'https://' + vcap.application_uris[0];
    }
  }
  const port = process.env.PORT || 4004;
  return 'http://localhost:' + port;
}

// Start the server
const express = require('express');
const app = express();
cds.app = app;

async function start() {
  await cds.emit('bootstrap', app);
  await cds.serve('all').in(app);

  // Mount UI AFTER CDS so it does not get overridden
  app.use('/', express.static(path.join(__dirname, 'ui')));

  await cds.emit('served', cds.services);

  const port = process.env.PORT || 4004;
  app.listen(port, () => {
    console.log('[cds] - server listening on http://localhost:' + port);
  });
}

start().catch(err => {
  console.error('Failed to start:', err);
  process.exit(1);
});