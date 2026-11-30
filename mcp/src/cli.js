#!/usr/bin/env node
// stdio entry point: npx -y yieldterminal-mcp
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./index.js";
import { apiKey, VERSION } from "./api.js";

const server = createServer();
await server.connect(new StdioServerTransport());
// stderr only: stdout carries the protocol. Never log the key itself.
console.error(`yieldterminal-mcp ${VERSION} ready (${apiKey() ? "API key set" : "no API key: free sample mode"})`);
