import { apiCredentialStatus, detectOfficialDesktopApp, measureAntigravityFootprint } from './fs_core.mjs';
import { executeMcpHubAction } from './mcp_hub.mjs';
import { detectAntigravityPlugins, detectRuntimes } from './pc_mcp_scanner.mjs';

export async function checkBetaModules(state) {
  const checks = [
    ['Session France Student', true,
      () => apiCredentialStatus(state),
      (r) => r.configured ? `Connecté (${r.mode || 'session'})` : 'Non connecté'],
    ['App officielle Desktop', true,
      () => detectOfficialDesktopApp(state, { force: true }),
      (r) => r.running ? `Active (${r.version || 'desktop'})` : r.installed ? `Installée · sync prêt` : 'Non installée (mode Web)'],
    ['Hub MCP Productivité', true,
      () => executeMcpHubAction({ action: 'status' }),
      (r) => `${r.enabledCount ?? 0} actif(s) · ${r.totalCatalog ?? 0} au catalogue · 4 natifs`],
    ['Empreinte Antigravity', true,
      () => measureAntigravityFootprint(),
      (r) => `${r.toolCount} outils · ${r.skillsCount} skills · -${r.overheadReductionPct} % tokens`],
    ['Plugins Antigravity', true,
      () => detectAntigravityPlugins(),
      (r) => r.healthy ? `${r.totalPlugins} plugins · 0 conflit` : `${r.conflicts?.length || 1} conflit(s)`],
    ['Runtimes locaux', true,
      () => detectRuntimes(),
      (r) => ['node', 'npx', 'uvx', 'git', 'python', 'docker'].filter((k) => r?.[k]).join(' · ') || 'Node.js'],
  ];
  return Promise.all(checks.map(async ([label, enabled, check, describe]) => {
    if (!enabled) return { label, status: 'Désactivé' };
    try {
      const result = await check();
      return { label, status: result?.ok === false ? 'Indisponible' : describe(result) };
    } catch {
      return { label, status: 'Vérification impossible' };
    }
  }));
}
