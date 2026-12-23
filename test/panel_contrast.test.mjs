import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const panelPath = new URL('../plugin/sidecars/fs_atg_panel/index.html', import.meta.url);
const EXPECTED_THEMES = ['fs', 'slate', 'night', 'black', 'gray', 'red', 'green', 'yellow'];

function parseHex(hex) {
  const clean = hex.trim().replace(/^#/, '');
  assert.match(clean, /^[0-9a-f]{3}$|^[0-9a-f]{6}$/i, `couleur hexadécimale invalide : ${hex}`);
  const full = clean.length === 3 ? clean.split('').map((ch) => ch + ch).join('') : clean;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function parseColor(value, backdropRgb = null) {
  const trimmed = value.trim();
  if (trimmed.startsWith('#')) return parseHex(trimmed);
  const rgbaMatch = trimmed.match(/^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)(?:\s*,\s*([0-9.]+))?\s*\)$/i);
  assert.ok(rgbaMatch, `couleur CSS non prise en charge : ${value}`);
  const rgb = [Number(rgbaMatch[1]), Number(rgbaMatch[2]), Number(rgbaMatch[3])];
  const alpha = rgbaMatch[4] === undefined ? 1 : Number(rgbaMatch[4]);
  if (alpha >= 1 || !backdropRgb) return rgb;
  return blend(rgb, alpha, backdropRgb);
}

function parseRgbTriplet(value) {
  const parts = value.split(',').map((part) => Number(part.trim()));
  assert.equal(parts.length, 3, `triplet RGB invalide : ${value}`);
  return parts;
}

function blend(fg, alpha, bg) {
  return [0, 1, 2].map((i) => fg[i] * alpha + bg[i] * (1 - alpha));
}

function relativeLuminance([r, g, b]) {
  const channel = (v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(rgbA, rgbB) {
  const l1 = relativeLuminance(rgbA);
  const l2 = relativeLuminance(rgbB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function extractVars(block) {
  const vars = {};
  for (const match of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    vars[match[1]] = match[2].trim();
  }
  return vars;
}

function parseThemeTokens(html) {
  const rootMatch = html.match(/:root\s*\{([^}]+)\}/);
  assert.ok(rootMatch, 'bloc :root introuvable dans index.html');
  const rootVars = extractVars(rootMatch[1]);

  const themes = { fs: { ...rootVars } };
  for (const match of html.matchAll(/body\[data-theme="([^"]+)"\]\s*\{([^}]+)\}/g)) {
    themes[match[1]] = { ...rootVars, ...extractVars(match[2]) };
  }

  const glassMatch = html.match(/body\.ui-liquid-glass,\s*body\[data-theme\]\.ui-liquid-glass\s*\{([^}]+)\}/);
  assert.ok(glassMatch, 'bloc Liquid Glass introuvable dans index.html');
  const glassVars = extractVars(glassMatch[1]);

  return { themes, glassVars };
}

test('contraste WCAG 2.2 AA : tous les 8 thèmes respectent les ratios texte, accent, bordures et focus', async () => {
  const html = await readFile(panelPath, 'utf8');
  const { themes } = parseThemeTokens(html);

  for (const name of EXPECTED_THEMES) {
    const t = themes[name];
    assert.ok(t, `thème manquant : ${name}`);

    const bg = parseColor(t['--fs-bg']);
    const card = parseColor(t['--fs-card']);
    const cardElev = parseColor(t['--fs-card-elev']);
    const input = parseColor(t['--fs-input']);
    const recessed = parseColor(t['--fs-recessed']);
    const accent = parseColor(t['--fs-accent']);
    const accentHover = parseColor(t['--fs-accent-hover']);
    const onAccent = parseColor(t['--fs-on-accent']);
    const accentText = parseColor(t['--fs-accent-text']);
    const accentRgb = parseRgbTriplet(t['--fs-accent-rgb']);
    const faint = parseColor(t['--fs-faint']);
    const borderInteractive = parseColor(t['--fs-border-interactive'], cardElev);
    const focusRing = parseColor(t['--fs-focus-ring']);

    const restingBtnRatio = contrastRatio(onAccent, accent);
    const hoverBtnRatio = contrastRatio(onAccent, accentHover);
    assert.ok(
      restingBtnRatio >= 4.5,
      `${name}: --fs-on-accent sur --fs-accent (${restingBtnRatio.toFixed(2)}:1) doit être >= 4.5:1`,
    );
    assert.ok(
      hoverBtnRatio >= 4.5,
      `${name}: --fs-on-accent sur --fs-accent-hover (${hoverBtnRatio.toFixed(2)}:1) doit être >= 4.5:1`,
    );

    const accentTextOnCard = contrastRatio(accentText, card);
    const accentTextOnElev = contrastRatio(accentText, cardElev);
    const accentPillBg = blend(accentRgb, 0.22, cardElev);
    const accentTextOnPill = contrastRatio(accentText, accentPillBg);
    assert.ok(
      accentTextOnCard >= 4.5,
      `${name}: --fs-accent-text sur --fs-card (${accentTextOnCard.toFixed(2)}:1) doit être >= 4.5:1`,
    );
    assert.ok(
      accentTextOnElev >= 4.5,
      `${name}: --fs-accent-text sur --fs-card-elev (${accentTextOnElev.toFixed(2)}:1) doit être >= 4.5:1`,
    );
    assert.ok(
      accentTextOnPill >= 4.5,
      `${name}: --fs-accent-text sur pilule active (${accentTextOnPill.toFixed(2)}:1) doit être >= 4.5:1`,
    );

    const faintOnCard = contrastRatio(faint, card);
    const faintOnElev = contrastRatio(faint, cardElev);
    assert.ok(
      faintOnCard >= 4.5,
      `${name}: --fs-faint sur --fs-card (${faintOnCard.toFixed(2)}:1) doit être >= 4.5:1`,
    );
    assert.ok(
      faintOnElev >= 4.5,
      `${name}: --fs-faint sur --fs-card-elev (${faintOnElev.toFixed(2)}:1) doit être >= 4.5:1`,
    );

    for (const [surfaceName, surfaceRgb] of [
      ['--fs-card', card],
      ['--fs-card-elev', cardElev],
      ['--fs-input', input],
      ['--fs-recessed', recessed],
    ]) {
      const borderRatio = contrastRatio(borderInteractive, surfaceRgb);
      assert.ok(
        borderRatio >= 3.0,
        `${name}: --fs-border-interactive sur ${surfaceName} (${borderRatio.toFixed(2)}:1) doit être >= 3.0:1`,
      );
    }

    for (const [surfaceName, surfaceRgb] of [
      ['--fs-bg', bg],
      ['--fs-card', card],
      ['--fs-card-elev', cardElev],
    ]) {
      const focusRatio = contrastRatio(focusRing, surfaceRgb);
      assert.ok(
        focusRatio >= 3.0,
        `${name}: --fs-focus-ring sur ${surfaceName} (${focusRatio.toFixed(2)}:1) doit être >= 3.0:1`,
      );
    }
  }
});

test('contraste WCAG 2.2 AA : Liquid Glass calibre --fs-faint et --fs-border-interactive sur tous les thèmes', async () => {
  const html = await readFile(panelPath, 'utf8');
  const { themes, glassVars } = parseThemeTokens(html);

  assert.ok(glassVars['--fs-faint'], 'Liquid Glass doit surcharger --fs-faint');
  assert.ok(glassVars['--fs-border-interactive'], 'Liquid Glass doit surcharger --fs-border-interactive');
  const glassFaint = parseColor(glassVars['--fs-faint']);

  for (const name of EXPECTED_THEMES) {
    const t = themes[name];
    const bgTop = parseColor(t['--fs-bg-top']);
    const glassPanel = parseRgbTriplet(t['--glass-panel']);

    // Worst-case translucent glass card surface (42% glass panel over bg-top + 14% top specular sheen)
    const glassCardSurface = blend([255, 255, 255], 0.14, blend(glassPanel, 0.42, bgTop));
    const glassElevSurface = blend([255, 255, 255], 0.14, blend(glassPanel, 0.56, bgTop));

    const faintRatioCard = contrastRatio(glassFaint, glassCardSurface);
    const faintRatioElev = contrastRatio(glassFaint, glassElevSurface);
    assert.ok(
      faintRatioCard >= 4.5,
      `${name}+glass: --fs-faint sur carte translucide (${faintRatioCard.toFixed(2)}:1) doit être >= 4.5:1`,
    );
    assert.ok(
      faintRatioElev >= 4.5,
      `${name}+glass: --fs-faint sur carte élevée translucide (${faintRatioElev.toFixed(2)}:1) doit être >= 4.5:1`,
    );

    const glassBorderCard = parseColor(glassVars['--fs-border-interactive'], glassCardSurface);
    const borderRatio = contrastRatio(glassBorderCard, glassCardSurface);
    assert.ok(
      borderRatio >= 3.0,
      `${name}+glass: --fs-border-interactive (${borderRatio.toFixed(2)}:1) doit être >= 3.0:1`,
    );
  }
});

test('sélecteurs CSS : tokens sémantiques appliqués et repli forced-colors préservé', async () => {
  const html = await readFile(panelPath, 'utf8');

  assert.match(html, /\.link-btn\s*\{[^}]*color:\s*var\(--fs-accent-text\)/);
  assert.match(html, /select,\s*input\[type="text"\],\s*input\[type="password"\],\s*input\[type="number"\],\s*textarea\s*\{[^}]*border:\s*1px solid var\(--fs-border-interactive\)/);
  assert.match(html, /input:focus,\s*select:focus,\s*textarea:focus\s*\{[^}]*var\(--fs-focus-ring\)/);
  assert.match(html, /\.power-track:focus-visible\s*\{[^}]*var\(--fs-focus-ring\)/);
  assert.match(html, /\.gauge-wrap:focus-visible\s+\.gauge\s*\{[^}]*var\(--fs-focus-ring\)/);
  assert.match(html, /@media\s*\(prefers-reduced-transparency:\s*reduce\),\s*\(forced-colors:\s*active\)/);
});
