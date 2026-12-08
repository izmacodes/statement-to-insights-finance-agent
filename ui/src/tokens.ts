export interface ContrastCheckSpec {
  id: string;
  fg: string;
  bg: string;
  minRatio: number;
  kind: 'body' | 'large_or_icon';
}

export const THEME_TOKENS = {
  // Base warm ivory layered surfaces
  ivoryBase: '#FAF7F2',
  ivoryMid: '#F3EDE2',
  ivoryDeep: '#EAE4DA',
  surfaceCard: '#FFFFFF',
  surfaceSoft: '#FDFBF7',
  borderWarm: '#DDD5C7',

  // Typography inks
  inkPrimary: '#1C1917',
  inkSecondary: '#57534E',
  inkMuted: '#68625B',

  // Semantic statuses (Teal, Amber, Coral, Indigo, Violet, Slate)
  completedBg: '#E6F5F3',
  completedBorder: '#8BCAC3',
  completedInk: '#0F5C54',
  completedAccent: '#0D7369',

  atRiskBg: '#FEF4E2',
  atRiskBorder: '#E5BC74',
  atRiskInk: '#7C4803',
  atRiskAccent: '#945604',

  breachBg: '#FCEAE6',
  breachBorder: '#E49E90',
  breachInk: '#982315',
  breachAccent: '#B92B1B',

  inProgressBg: '#EBF0FD',
  inProgressBorder: '#A1B6EF',
  inProgressInk: '#29408A',
  inProgressAccent: '#3653B3',

  conflictBg: '#F3ECFD',
  conflictBorder: '#C0A2EE',
  conflictInk: '#54298E',
  conflictAccent: '#6835AE',

  pendingBg: '#EEF1F4',
  pendingBorder: '#BCC5CF',
  pendingInk: '#3B4552',
  pendingAccent: '#4B5666',
} as const;

export const CONTRAST_PAIRS: ContrastCheckSpec[] = [
  // Primary and secondary text on warm ivory & card surfaces (body >= 4.5:1)
  { id: 'inkPrimary on ivoryBase', fg: THEME_TOKENS.inkPrimary, bg: THEME_TOKENS.ivoryBase, minRatio: 4.5, kind: 'body' },
  { id: 'inkPrimary on ivoryDeep', fg: THEME_TOKENS.inkPrimary, bg: THEME_TOKENS.ivoryDeep, minRatio: 4.5, kind: 'body' },
  { id: 'inkPrimary on surfaceCard', fg: THEME_TOKENS.inkPrimary, bg: THEME_TOKENS.surfaceCard, minRatio: 4.5, kind: 'body' },
  { id: 'inkSecondary on ivoryBase', fg: THEME_TOKENS.inkSecondary, bg: THEME_TOKENS.ivoryBase, minRatio: 4.5, kind: 'body' },
  { id: 'inkSecondary on surfaceCard', fg: THEME_TOKENS.inkSecondary, bg: THEME_TOKENS.surfaceCard, minRatio: 4.5, kind: 'body' },
  { id: 'inkMuted on surfaceCard', fg: THEME_TOKENS.inkMuted, bg: THEME_TOKENS.surfaceCard, minRatio: 4.5, kind: 'body' },
  { id: 'inkMuted on ivoryBase', fg: THEME_TOKENS.inkMuted, bg: THEME_TOKENS.ivoryBase, minRatio: 4.5, kind: 'body' },

  // Semantic status text on status surface & white card (body >= 4.5:1)
  { id: 'completedInk on completedBg', fg: THEME_TOKENS.completedInk, bg: THEME_TOKENS.completedBg, minRatio: 4.5, kind: 'body' },
  { id: 'completedInk on surfaceCard', fg: THEME_TOKENS.completedInk, bg: THEME_TOKENS.surfaceCard, minRatio: 4.5, kind: 'body' },
  { id: 'atRiskInk on atRiskBg', fg: THEME_TOKENS.atRiskInk, bg: THEME_TOKENS.atRiskBg, minRatio: 4.5, kind: 'body' },
  { id: 'atRiskInk on surfaceCard', fg: THEME_TOKENS.atRiskInk, bg: THEME_TOKENS.surfaceCard, minRatio: 4.5, kind: 'body' },
  { id: 'breachInk on breachBg', fg: THEME_TOKENS.breachInk, bg: THEME_TOKENS.breachBg, minRatio: 4.5, kind: 'body' },
  { id: 'breachInk on surfaceCard', fg: THEME_TOKENS.breachInk, bg: THEME_TOKENS.surfaceCard, minRatio: 4.5, kind: 'body' },
  { id: 'inProgressInk on inProgressBg', fg: THEME_TOKENS.inProgressInk, bg: THEME_TOKENS.inProgressBg, minRatio: 4.5, kind: 'body' },
  { id: 'inProgressInk on surfaceCard', fg: THEME_TOKENS.inProgressInk, bg: THEME_TOKENS.surfaceCard, minRatio: 4.5, kind: 'body' },
  { id: 'conflictInk on conflictBg', fg: THEME_TOKENS.conflictInk, bg: THEME_TOKENS.conflictBg, minRatio: 4.5, kind: 'body' },
  { id: 'conflictInk on surfaceCard', fg: THEME_TOKENS.conflictInk, bg: THEME_TOKENS.surfaceCard, minRatio: 4.5, kind: 'body' },
  { id: 'pendingInk on pendingBg', fg: THEME_TOKENS.pendingInk, bg: THEME_TOKENS.pendingBg, minRatio: 4.5, kind: 'body' },
  { id: 'pendingInk on surfaceCard', fg: THEME_TOKENS.pendingInk, bg: THEME_TOKENS.surfaceCard, minRatio: 4.5, kind: 'body' },

  // Large graphics / icons / rings on ivory & white surfaces (>= 3.0:1)
  { id: 'completedAccent on ivoryBase', fg: THEME_TOKENS.completedAccent, bg: THEME_TOKENS.ivoryBase, minRatio: 3.0, kind: 'large_or_icon' },
  { id: 'atRiskAccent on ivoryBase', fg: THEME_TOKENS.atRiskAccent, bg: THEME_TOKENS.ivoryBase, minRatio: 3.0, kind: 'large_or_icon' },
  { id: 'breachAccent on ivoryBase', fg: THEME_TOKENS.breachAccent, bg: THEME_TOKENS.ivoryBase, minRatio: 3.0, kind: 'large_or_icon' },
  { id: 'inProgressAccent on ivoryBase', fg: THEME_TOKENS.inProgressAccent, bg: THEME_TOKENS.ivoryBase, minRatio: 3.0, kind: 'large_or_icon' },
  { id: 'conflictAccent on ivoryBase', fg: THEME_TOKENS.conflictAccent, bg: THEME_TOKENS.ivoryBase, minRatio: 3.0, kind: 'large_or_icon' },
  { id: 'pendingAccent on ivoryBase', fg: THEME_TOKENS.pendingAccent, bg: THEME_TOKENS.ivoryBase, minRatio: 3.0, kind: 'large_or_icon' },
];

function linearizeChannel(channel8Bit: number): number {
  const srgb = channel8Bit / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  const r = linearizeChannel(parseInt(clean.slice(0, 2), 16));
  const g = linearizeChannel(parseInt(clean.slice(2, 4), 16));
  const b = linearizeChannel(parseInt(clean.slice(4, 6), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(fgHex: string, bgHex: string): number {
  const lum1 = relativeLuminance(fgHex);
  const lum2 = relativeLuminance(bgHex);
  const lighter = Math.max(lum1, lum2);
  const darker = Math.min(lum1, lum2);
  return (lighter + 0.05) / (darker + 0.05);
}
