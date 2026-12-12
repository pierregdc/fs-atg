import { executeComputerAction } from './computer_use.mjs';
import { executeCanvasAction } from './canvas_tools.mjs';
import { executeMediaAction } from './media_tools.mjs';
import { executeMcpHubAction } from './mcp_hub.mjs';
import { getChromeBridgeStatus } from './chrome_bridge.mjs';
import { executeBlenderAction } from './blender_tools.mjs';

export async function checkBetaModules(state) {
  const checks = [
    ['Contrôle du bureau', state.computerUseEnabled !== false,
      () => executeComputerAction({ action: 'screen_info' }, { permissionMode: 'plan' }),
      () => 'Écran détecté'],
    ['Aperçu interactif', state.canvasMode !== 'off',
      () => executeCanvasAction({ action: 'list' }), () => 'Bibliothèque accessible'],
    ['Images et vidéo', state.mediaToolsEnabled !== false,
      () => executeMediaAction({ action: 'capabilities' }, { mediaToolsEnabled: true }),
      r => r.ffmpeg ? 'FFmpeg détecté' : 'FFmpeg absent'],
    ['Blender', true, () => executeBlenderAction({ action: 'status' }),
      r => r.liveConnected ? 'Port local ouvert' : r.installed ? 'Installé · pont inactif' : 'Non détecté'],
    ['Connecteurs MCP', true, () => executeMcpHubAction({ action: 'status' }),
      r => r.totalCatalog + ' au catalogue'],
    ['Chrome', state.chromeExtensionEnabled, () => getChromeBridgeStatus(),
      r => r.connected ? 'Extension connectée' : 'En attente de connexion'],
  ];
  return Promise.all(checks.map(async ([label, enabled, check, describe]) => {
    if (!enabled) return { label, status: 'Désactivé' };
    try {
      const result = await check();
      return { label, status: result?.ok === false ? 'Indisponible' : describe(result) };
    } catch { return { label, status: 'Vérification impossible' }; }
  }));
}
