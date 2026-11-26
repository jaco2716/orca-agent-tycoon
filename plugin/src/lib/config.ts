// The person's own setup: Azure DevOps, pipelines, the ops room and the first messages the buttons
// send. Kept in orca-agent-tycoon.config.json beside the plugin folder (not in git); the first start asks for it.
// Pure: the worker reads and writes the file, the panel shows the form.

/** A conveyor belt: YAML build definitions, or one classic release definition. */
export interface PipelineConfig {
  name: string
  project: string
  builds?: number[]
  release?: number
}

/** First messages; `{ref}` is the PBI or PR link or number, `{pr}` the PR number. */
export interface Prompts {
  feature: string
  review: string
  createPr: string
  postPr: string
  testInSim: string
  runTests: string
  fixReview: string
}

export interface KontorConfig {
  /** Azure DevOps organisation, as in dev.azure.com/<org>; empty turns PRs, pipelines and PBIs off. */
  adoOrg: string
  /** Projects whose PRs count: yours and those you review. */
  prProjects: string[]
  /** The PBI list: the team whose sprints it shows, in its project; empty turns it off. */
  backlogProject: string
  backlogTeam: string
  pipelines: PipelineConfig[]
  /** The ops room's folder (`~` allowed); empty: no ops room. */
  opsFolder: string
  /** The ops room's buttons; a `|` in the message puts it in the box to finish first, with the cursor there. */
  opsActions: { label: string; prompt: string }[]
  /** Where new rooms branch from. */
  defaultBase: string
  /** Repos that get the "Test i sim" button. */
  simRepos: string[]
  /** The fewest digits a work item number in a branch name has; fewer is read as something else (a PR). */
  workItemDigits: number
  prompts: Prompts
}

export const DEFAULT_CONFIG: KontorConfig = {
  adoOrg: '',
  prProjects: [],
  backlogProject: '',
  backlogTeam: '',
  pipelines: [],
  opsFolder: '',
  opsActions: [],
  defaultBase: 'origin/main',
  simRepos: [],
  workItemDigits: 4,
  prompts: {
    feature: 'Start på work item {ref}: læs det og dets kommentarer, og lav en plan, før du skriver kode.',
    review:
      "Review PR {ref}. Hent først PR'ens source-branch, og check den ud her i worktreet. " +
      "Læs PR'en og dens work item. Gennemgå diffen mod target-branchen i to runder med subagents, og kør tests, hvor det giver mening. " +
      "Ret ikke kode. Saml fundene som udkast til PR-kommentarer med fil og linje, og post intet i PR'en, før jeg beder om det.",
    createPr: 'Lav en pull request for denne branch med en kort beskrivelse af ændringen.',
    postPr: 'Skriv en kort besked til reviewerne om PR !{pr}, som jeg kan sende videre.',
    testInSim: 'Test ændringen i simulatoren, og fortæl kort, hvad du så.',
    runTests: 'Kør projektets tests (fx yarn test eller dotnet test), og fortæl kort, hvad der fejler. Ret ikke noget endnu.',
    fixReview:
      "Hent de åbne review-kommentarer på PR !{pr}, og ret dem i koden her. " +
      "Commit lokalt, men push ikke, og svar ikke i PR'en, før jeg har set rettelserne."
  }
}

const text = (v: unknown, fallback: string) => (typeof v === 'string' ? v.trim() : fallback)
const list = (v: unknown, fallback: string[]) => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && !!s.trim()).map((s) => s.trim()) : fallback)
const ids = (v: unknown) => (Array.isArray(v) ? v.filter((n): n is number => Number.isInteger(n) && n > 0) : [])

/**
 * The config from whatever the file holds, with defaults for what is missing. Values that end up in
 * URLs or git are checked here: the organisation is a plain name, pipeline ids are whole numbers.
 */
export function parseConfig(raw: unknown): KontorConfig {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const d = DEFAULT_CONFIG
  const org = text(r.adoOrg, d.adoOrg)
  const prompts = r.prompts && typeof r.prompts === 'object' ? (r.prompts as Record<string, unknown>) : {}
  return {
    adoOrg: /^[A-Za-z0-9._-]*$/.test(org) ? org : '',
    prProjects: list(r.prProjects, d.prProjects),
    backlogProject: text(r.backlogProject, d.backlogProject),
    backlogTeam: text(r.backlogTeam, d.backlogTeam),
    pipelines: (Array.isArray(r.pipelines) ? r.pipelines : []).flatMap((p): PipelineConfig[] => {
      const o = p && typeof p === 'object' ? (p as Record<string, unknown>) : {}
      const name = text(o.name, '')
      const project = text(o.project, '')
      const builds = ids(o.builds)
      const release = Number.isInteger(o.release) && (o.release as number) > 0 ? (o.release as number) : undefined
      if (!name || !project || (!builds.length && !release)) return []
      return [builds.length ? { name, project, builds } : { name, project, release }]
    }),
    opsFolder: text(r.opsFolder, d.opsFolder),
    opsActions: (Array.isArray(r.opsActions) ? r.opsActions : []).flatMap((a) => {
      const o = a && typeof a === 'object' ? (a as Record<string, unknown>) : {}
      const label = text(o.label, '')
      const prompt = text(o.prompt, '')
      return label && prompt ? [{ label, prompt }] : []
    }),
    defaultBase: text(r.defaultBase, d.defaultBase) || d.defaultBase,
    simRepos: list(r.simRepos, d.simRepos),
    workItemDigits: Number.isInteger(r.workItemDigits) && (r.workItemDigits as number) >= 1 && (r.workItemDigits as number) <= 9 ? (r.workItemDigits as number) : d.workItemDigits,
    prompts: Object.fromEntries(Object.entries(d.prompts).map(([k, v]) => [k, text(prompts[k], v) || v])) as unknown as Prompts
  }
}

/** A prompt with its placeholders filled in. */
export function fill(template: string, values: { ref?: string; pr?: number | null }): string {
  return template.replace(/\{ref\}/g, values.ref ?? '').replace(/\{pr\}/g, values.pr != null ? String(values.pr) : '')
}

// The setup form edits the lists as plain text, one per line.

/** "App | My project | build 1785, 1784" or "API | My project | release 476". */
export function pipelinesToText(list: readonly PipelineConfig[]): string {
  return list.map((p) => `${p.name} | ${p.project} | ${p.builds?.length ? `build ${p.builds.join(', ')}` : `release ${p.release}`}`).join('\n')
}

export function pipelinesFromText(text: string): PipelineConfig[] {
  return parseConfig({
    pipelines: text.split('\n').flatMap((line) => {
      const [name, project, what] = line.split('|').map((s) => s.trim())
      const m = /^(build|release)\s+([\d,\s]+)$/i.exec(what ?? '')
      if (!name || !project || !m) return []
      const numbers = m[2].split(',').map((n) => Number(n.trim())).filter(Boolean)
      return [m[1].toLowerCase() === 'build' ? { name, project, builds: numbers } : { name, project, release: numbers[0] }]
    })
  }).pipelines
}

/** "Support-mails = /app-support-mail-drafts", one button per line. */
export function opsToText(list: KontorConfig['opsActions']): string {
  return list.map((a) => `${a.label} = ${a.prompt}`).join('\n')
}

export function opsFromText(text: string): KontorConfig['opsActions'] {
  return text.split('\n').flatMap((line) => {
    const at = line.indexOf('=')
    const label = line.slice(0, at).trim()
    const prompt = line.slice(at + 1).trim()
    return at > 0 && label && prompt ? [{ label, prompt }] : []
  })
}

/** "a, b" into a list without blanks. */
export const splitList = (text: string): string[] => text.split(',').map((s) => s.trim()).filter(Boolean)
