// Which dance move (and where on the floor) a tool call gives a character; the names are the old furniture.

export type Activity =
  | 'desk' // typing at the desk
  | 'books' // bookshelf: reading and searching
  | 'rack' // server rack: shell commands
  | 'lab' // lab bench: tests
  | 'mail' // mailbox: git push, PRs
  | 'archive' // archive cabinet: databases
  | 'window' // window with binoculars: the web
  | 'charts' // chart board: analytics
  | 'phone' // phone booth: simulators and devices
  | 'board' // whiteboard: todo lists
  | 'boss' // walks to your desk: a question for you
  | 'bell' // rings for a helper: subagents
  | 'easel' // easel: documents and artifacts

const TEST = /\b(jest|vitest|pytest|mocha|dotnet test|(yarn|npm|pnpm) (run )?(test|e2e)|maestro test|orca plugin (test|check))\b/
const PUSH = /\bgit (push|commit)\b|\baz repos pr\b/
const DATABASE = /\b(sqlcmd|psql|sqlite3|mysql|run-sql)\b/
const DEVICE = /\b(xcrun simctl|maestro|adb|eas build)\b/
const WEB = /\b(curl|wget)\b/

export function activityOf(tool: string | null, input: string | null): Activity {
  if (!tool) return 'desk'
  const text = input ?? ''
  if (tool === 'Bash' || tool === 'BashOutput' || tool === 'Monitor') {
    if (TEST.test(text)) return 'lab'
    if (PUSH.test(text)) return 'mail'
    if (DATABASE.test(text)) return 'archive'
    if (DEVICE.test(text)) return 'phone'
    if (WEB.test(text)) return 'window'
    return 'rack'
  }
  if (/^(Read|Grep|Glob|LS|NotebookRead|Skill|ToolSearch)$/.test(tool)) return 'books'
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool)) return 'desk'
  if (/^(WebSearch|WebFetch)$/.test(tool)) return 'window'
  if (/^(TodoWrite|TaskCreate|TaskUpdate|TaskList|TaskGet)$/.test(tool)) return 'board'
  if (/^(AskUserQuestion|ExitPlanMode)$/.test(tool)) return 'boss'
  if (/^(Agent|Task|Workflow|SendMessage)$/.test(tool)) return 'bell'
  if (/^(Artifact|ArtifactData)$|Claude_Docs/.test(tool)) return 'easel'
  if (/maestro/i.test(tool)) return 'phone'
  if (/posthog|insights|Claude_Data|analytics/i.test(tool)) return 'charts'
  return 'desk'
}

export function isTestRun(tool: string, input: string): boolean {
  return tool === 'Bash' && TEST.test(input)
}

export function isPush(tool: string, input: string): boolean {
  return tool === 'Bash' && /\bgit push\b/.test(input)
}

/** Danish label for the card: the dance move the tool gives, e.g. "laver robotten". */
export const ACTIVITY_LABEL: Record<Activity, string> = {
  desk: 'danser',
  books: 'laver robotten',
  rack: 'har armene i vejret',
  lab: 'går i split',
  mail: 'danser ved stangen',
  archive: 'laver ormen',
  window: 'moonwalker',
  charts: 'peger mod diskokuglen',
  phone: 'står på hovedet',
  board: 'klapper i takt',
  boss: 'på vej hen til DJ-pulten',
  bell: 'danser med sine hjælpere',
  easel: 'snurrer rundt'
}
