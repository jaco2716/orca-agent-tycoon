// Pixel sprites drawn from letter maps; every colour comes from a palette, so each session gets
// its own look from its key. All art is original and drawn in code: no image files, no network.
import { hash } from '../lib/text.ts'

export type Palette = Record<string, string>

/** 8×12 office worker facing the viewer. h hair, s skin, E eyes, t shirt, p trousers, k shoes. */
export const BODY = [
  '..hhhh..',
  '.hhhhhh.',
  '.hssssh.',
  '.sEssEs.',
  '.ssssss.',
  '..ssss..',
  '.tttttt.',
  'tttttttt',
  's.tttt.s',
  '..pppp..',
  '..p..p..',
  '..k..k..'
]

/** 6×8 helper (subagent) with a cap in its agent type's colour. */
export const MINI = ['.cccc.', 'cccccc', 'sEssEs', '.ssss.', '.tttt.', 'tttttt', '.p..p.', '.k..k.']

/** 8×10 ghost for sessions nobody has touched for a long time. */
export const GHOST = ['..gggg..', '.gggggg.', 'gEggggEg', 'gggggggg', 'gggooggg', 'gggggggg', 'gggggggg', 'gggggggg', 'g.gg.gg.', '..g...g.']

/** 8×10 robot for an Orca automation. */
export const ROBOT = ['...a....', '..mmmm..', '.mEmmEm.', '.mmmmmm.', '..mmmm..', '.bbbbbb.', 'mbbbbbbm', '.bbbbbb.', '.b....b.', '.m....m.']

const HAIR = ['#2b1d14', '#6b3e1f', '#d9b26f', '#a33b20', '#1d1d1d', '#9a9a9a', '#e6c48f', '#4a2c1a']
const SKIN = ['#f2c9a0', '#e0ac7e', '#b97a50', '#8d5534', '#f7d7b5']
const SHIRT = ['#d97757', '#5b8def', '#43a047', '#8e5bd6', '#e0a400', '#d64545', '#2bb3a3', '#ec7fb3', '#607d8b']
const PANTS = ['#2f3b52', '#3d3d3d', '#4b3a2a', '#24425e']

/** The same key always gives the same person. */
export function paletteFor(key: string): Palette {
  const h = hash(key)
  return {
    h: HAIR[h % HAIR.length],
    s: SKIN[(h >>> 4) % SKIN.length],
    E: '#1b1b1b',
    t: SHIRT[(h >>> 8) % SHIRT.length],
    p: PANTS[(h >>> 12) % PANTS.length],
    k: '#1b1b1b'
  }
}

export const ME_PALETTE: Palette = { h: '#3e2723', s: '#f2c9a0', E: '#1b1b1b', t: '#263238', p: '#263238', k: '#1b1b1b' }

/** Remee, the guest who joins a big party: dark skin, black shirt, white trousers, and a grey cowboy hat. */
export const GUEST_PALETTE: Palette = { h: '#1d1d1d', s: '#5a3825', E: '#1b1b1b', t: '#141414', p: '#f5f5f5', k: '#3e2723' }
/** 10 wide, one pixel out on each side of the head: crown, band and brim. */
export const COWBOY_HAT = { rows: ['...cccc...', '..cbbbbc..', 'cccccccccc'], colors: { c: '#9e9e9e', b: '#5f5f5f' } }

const HELPER_COLORS: [RegExp, string][] = [
  [/explore/i, '#26a69a'],
  [/plan/i, '#7e57c2'],
  [/review/i, '#e53935'],
  [/web|fetch/i, '#29b6f6'],
  [/general/i, '#ffa726'],
  [/guide/i, '#8d6e63']
]

export function helperPalette(type: string, key: string): Palette {
  const cap = HELPER_COLORS.find(([re]) => re.test(type))?.[1] ?? '#9e9d24'
  return { ...paletteFor(key), c: cap }
}

/** A hat per level: 1 none, 2 cap, 3 beanie, 4 headphones, 5 top hat, 6 crown, 7 crown with a gem. */
export const HATS: Record<number, { rows: string[]; colors: Palette } | undefined> = {
  2: { rows: ['.cccc...', 'cccccccc'], colors: { c: '#1e88e5' } },
  3: { rows: ['..cc....', '.cccccc.', 'cccccccc'], colors: { c: '#e53935' } },
  4: { rows: ['.cccccc.', 'c......c', 'c......c'], colors: { c: '#37474f' } },
  5: { rows: ['..cccc..', '..cccc..', '..cccc..', '.cccccc.'], colors: { c: '#212121' } },
  6: { rows: ['.c.cc.c.', '.cccccc.'], colors: { c: '#ffca28' } },
  7: { rows: ['.c.rc.c.', '.cccccc.'], colors: { c: '#ffca28', r: '#e53935' } }
}

export const BOOKS = ['#c62828', '#1565c0', '#2e7d32', '#f9a825', '#6a1b9a', '#00838f']
export const CONFETTI = ['#ffd54f', '#ef5350', '#42a5f5', '#66bb6a', '#ab47bc']
export const NEON = ['#ff4fd8', '#40c4ff', '#b2ff59', '#ffd740', '#ff5252', '#7c4dff']
