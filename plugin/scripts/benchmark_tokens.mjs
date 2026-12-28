#!/usr/bin/env node
/**
 * benchmark_tokens.mjs — Mesure reproductible de l'empreinte contexte Antigravity
 * (v3.0.0 avant refonte vs v4.0.0 après refonte) + vérification des connecteurs MCP productivité.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MCP_TOOL_CATALOG, measureAntigravityFootprint } from '../fs_core.mjs';
import { detectAntigravityPlugins } from '../pc_mcp_scanner.mjs';
import { executeMcpHubAction } from '../mcp_hub.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pluginRoot = join(__dirname, '..');

const v3Baseline = {
  mcpToolsExposed: 186,       // 23 fs-atg + 69 roblox + 52 discord + 23 k8s + 19 docker
  mcpSchemaBytes: 130_477,    // mesuré dans ~/.gemini/antigravity/mcp/fs-atg_*
  skillsCount: 23,
  skillsIndexBytes: 4_692,
  rulesBytes: 1_746,
  agentBytes: 4_059,
  sidecarHtmlBytes: 688_932,
  sidecarHtmlLines: 12_454,
};

const footprint = measureAntigravityFootprint(pluginRoot);
const compat = detectAntigravityPlugins();
const uiHtmlPath = join(pluginRoot, 'sidecars', 'fs_atg_panel', 'index.html');
const uiCssPath = join(pluginRoot, 'sidecars', 'fs_atg_panel', 'app.css');
const uiJsPath = join(pluginRoot, 'sidecars', 'fs_atg_panel', 'app.js');
const uiBytes = [uiHtmlPath, uiCssPath, uiJsPath].reduce((s, p) => s + (existsSync(p) ? statSync(p).size : 0), 0);
const uiHtmlLines = existsSync(uiHtmlPath) ? readFileSync(uiHtmlPath, 'utf8').split(/\r?\n/).length : 0;

// Measure live schema bytes in ~/.gemini/antigravity/mcp/fs-atg_fs-atg (active server only)
let liveSchemaTools = 0;
let liveSchemaBytes = 0;
const activeMcpDir = join(process.env.USERPROFILE || process.env.HOME || '', '.gemini', 'antigravity', 'mcp', 'fs-atg_fs-atg');
if (existsSync(activeMcpDir)) {
  for (const f of readdirSync(activeMcpDir).filter((x) => x.endsWith('.json'))) {
    liveSchemaTools++;
    liveSchemaBytes += statSync(join(activeMcpDir, f)).size;
  }
}

const nativeTests = await Promise.all(['git', 'fetch', 'documents', 'sqlite'].map((id) =>
  executeMcpHubAction({ action: 'test', connectorId: id, workspaceRoot: join(pluginRoot, '..') }),
));

const report = {
  v3Baseline,
  v4Measured: {
    mcpToolsDeclared: MCP_TOOL_CATALOG.length,
    liveAntigravityMcpTools: liveSchemaTools || null,
    liveAntigravitySchemaBytes: liveSchemaBytes || null,
    skillsCount: footprint.skillsCount,
    skillsIndexBytes: footprint.skillsIndexBytes,
    rulesBytes: footprint.rulesBytes,
    agentBytes: footprint.agentBytes,
    alwaysInPromptTokens: footprint.alwaysInPromptTokens,
    overheadReductionPct: footprint.overheadReductionPct,
    sidecarUiTotalBytes: uiBytes,
    sidecarHtmlLines: uiHtmlLines,
    uiReductionPct: Math.round((1 - uiBytes / v3Baseline.sidecarHtmlBytes) * 100),
  },
  antigravityCompatibility: compat,
  nativeProductivityMcps: nativeTests.map(({ connectorId, ok, toolsCount, latencyMs, badge }) => ({
    connectorId, ok, toolsCount, latencyMs, badge,
  })),
};

console.log(JSON.stringify(report, null, 2));
