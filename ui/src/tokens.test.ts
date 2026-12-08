import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTRAST_PAIRS, THEME_TOKENS, contrastRatio } from './tokens';

describe('Design system WCAG AA contrast and CSS token sync', () => {
  it('matches theme.css hex tokens', () => {
    const css = readFileSync(resolve(import.meta.dirname, 'theme.css'), 'utf-8');
    for (const [name, hex] of Object.entries(THEME_TOKENS)) {
      expect(css.toLowerCase(), `Expected token ${name} (${hex}) in theme.css`).toContain(
        hex.toLowerCase()
      );
    }
  });

  it('meets WCAG AA contrast thresholds (4.5:1 body, 3.0:1 large/icon)', () => {
    for (const pair of CONTRAST_PAIRS) {
      const ratio = contrastRatio(pair.fg, pair.bg);
      expect(
        ratio,
        `${pair.id} (${pair.fg} on ${pair.bg}) ratio ${ratio.toFixed(2)} < ${pair.minRatio}`
      ).toBeGreaterThanOrEqual(pair.minRatio);
    }
  });
});
