import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// sources.ts reads ~/.claude when it loads, so HOME must point at the fake one first.
process.env.HOME = mkdtempSync(join(tmpdir(), 'tycoon-'))
const { helpersOf } = await import('../plugin/src/worker/sources.ts')
const { projectSlug } = await import('../plugin/src/lib/text.ts')

test('helpersOf finds workflow agents and keeps a parent waiting for its own subagent', async () => {
  const dir = join(process.env.HOME!, '.claude', 'projects', projectSlug('/repo'), 's1', 'subagents')
  const run = join(dir, 'workflows', 'wf_1')
  mkdirSync(run, { recursive: true })
  const now = Date.now()
  const agent = (at: string, id: string, meta: object, minutesAgo: number) => {
    for (const ext of ['.meta.json', '.jsonl']) {
      writeFileSync(join(at, id + ext), ext === '.jsonl' ? '' : JSON.stringify(meta))
      const t = new Date(now - minutesAgo * 60_000)
      utimesSync(join(at, id + ext), t, t)
    }
  }
  agent(run, 'agent-review', { agentType: 'workflow-subagent', description: 'review', spawnDepth: 1 }, 1)
  agent(run, 'agent-waiting', { agentType: 'workflow-subagent', description: 'waits', spawnDepth: 1 }, 20)
  agent(dir, 'agent-child', { agentType: 'general-purpose', parentAgentId: 'agent-waiting', spawnDepth: 2 }, 1)
  agent(run, 'agent-stale', { agentType: 'workflow-subagent', spawnDepth: 1 }, 20)

  const { active } = await helpersOf('/repo', 's1', now)
  assert.deepEqual(active.map((h) => h.id).sort(), ['agent-child', 'agent-review', 'agent-waiting'])
})
