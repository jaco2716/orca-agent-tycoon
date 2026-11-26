// A new room is a new Orca worktree with a Claude in it. These pure helpers turn what the person
// typed (a PBI or PR link or number) into the worktree's name and Claude's first message, and
// decide which quick buttons a room offers.
import type { Agent, QuickAction, Room } from '../protocol.ts'
import { fill, type KontorConfig, type Prompts } from './config.ts'

export type RoomKind = 'feature' | 'review' | 'other'

export const QUICK_LABEL: Record<QuickAction, string> = {
  createPr: 'Lav PR',
  postPr: 'Post PR i Teams',
  testInSim: 'Test i sim',
  runTests: 'Kør tests',
  fixReview: 'Ret review-kommentarer'
}

/**
 * Whether a quick button may type its task into the agent itself: a live terminal (a chat cannot
 * be written to) that has finished its turn. Never while it works, waits at a permission prompt or
 * asks you something, because the text would land in that prompt.
 */
export function canTakeTask(a: Pick<Agent, 'outside' | 'live' | 'terminal' | 'state'>): boolean {
  return !a.outside && a.live && !!a.terminal && a.state === 'done'
}

/** A branch work happens on, as opposed to the long-lived ones PRs go into. */
export function isFeatureBranch(branch: string): boolean {
  return !!branch && !/^(master|main|develop|uat)$/.test(branch)
}

/** The quick buttons that make sense for a room: no PR yet, a PR to post, comments to fix, and so on. */
export function quickActions(room: Pick<Room, 'branch' | 'repo' | 'path' | 'pr'> & { ops?: boolean; bot?: string | null }, simRepos: readonly string[]): QuickAction[] {
  // Merged: the room is done. The ops room has its own buttons, and a bot is run by its automations.
  if (!room.path || room.ops || room.bot || room.pr?.status === 'completed') return []
  const open = room.pr && (room.pr.status === 'active' || room.pr.status === 'draft') ? room.pr : null
  const out: QuickAction[] = []
  if (isFeatureBranch(room.branch) && !open) out.push('createPr')
  if (open) out.push('postPr')
  if (simRepos.includes(room.repo)) out.push('testInSim')
  out.push('runTests')
  if (open && open.threads > 0) out.push('fixReview')
  return out
}

/** The first message of the new Claude a quick button starts; null when the room does not offer it. */
export function quickPrompt(
  action: QuickAction,
  room: Pick<Room, 'branch' | 'repo' | 'path' | 'pr'> & { ops?: boolean; bot?: string | null },
  config: Pick<KontorConfig, 'simRepos' | 'prompts'>
): string | null {
  if (!quickActions(room, config.simRepos).includes(action)) return null
  return fill(config.prompts[action], { pr: room.pr?.id })
}

/** "feature" for a work item link or #number, "review" for a PR link or !number; null when it cannot tell. */
export function kindOfRef(text: string): RoomKind | null {
  const t = text.trim()
  if (/pullrequest\/\d+/i.test(t) || /^!\d+$/.test(t)) return 'review'
  if (/workitems?\/(edit\/)?\d+/i.test(t) || /^#\d+$/.test(t)) return 'feature'
  return null
}

/** The number in a PBI or PR link, or in "156600", "#156600" and "!25596". */
export function refNumber(text: string): number | null {
  const t = text.trim()
  const match = /(?:_workitems\/edit|workitems|pullrequest)\/(\d+)/i.exec(t) ?? /^[#!]?(\d{2,9})$/.exec(t)
  return match ? Number(match[1]) : null
}

/** "156600" for a feature, "pr-25596" for a review; the person may type their own. */
export function defaultRoomName(kind: RoomKind, ref: string): string {
  const n = refNumber(ref)
  if (!n) return ''
  return kind === 'review' ? `pr-${n}` : kind === 'feature' ? String(n) : ''
}

/** Claude's first message: start the PBI, or review the PR without posting anything yet. */
export function defaultPrompt(kind: RoomKind, ref: string, prompts: Pick<Prompts, 'feature' | 'review'>): string {
  const text = ref.trim()
  if (!text || kind === 'other') return ''
  if (kind === 'feature') return fill(prompts.feature, { ref: text })
  return fill(prompts.review, { ref: /^[#!]?\d+$/.test(text) ? `!${refNumber(text)}` : text, pr: refNumber(text) })
}

/** "154944-ambassadoer-modal-der-opfordrer" from a PBI's number and title, cut at a whole word. */
export function slugRoomName(id: number, title: string): string {
  const full = title
    .toLowerCase()
    .replace(/æ/g, 'ae')
    .replace(/ø/g, 'oe')
    .replace(/å/g, 'aa')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  const cut = full.slice(0, 41)
  const slug = full.length <= 40 ? full : cut.slice(0, cut.lastIndexOf('-') > 0 ? cut.lastIndexOf('-') : 40)
  return slug ? `${id}-${slug}` : String(id)
}

/** Worktree names Orca and git accept: letters, digits, dot, dash and underscore. */
export function validRoomName(name: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,60}$/.test(name)
}

/** A start point such as "origin/master" or "sprint/11"; no spaces or option-like values. */
export function validBase(base: string): boolean {
  return base === '' || /^[A-Za-z0-9][A-Za-z0-9._/-]{0,120}$/.test(base)
}
