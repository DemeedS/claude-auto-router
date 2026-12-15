import type { Register } from 'claude-code'
import { appendFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

type Tier = { model: string; effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max'; label: string }

// Edit these to change what each difficulty level uses.
const SONNET = 'claude-sonnet-5-5'
const OPUS = 'claude-opus-5-5'
const TIERS: Record<string, Tier> = {
  easy: { model: SONNET, effort: 'low', label: 'Sonnet · low' },
  normal: { model: SONNET, effort: 'medium', label: 'Sonnet · medium' },
  hard: { model: OPUS, effort: 'high', label: 'Opus · high' },
  extreme: { model: OPUS, effort: 'max', label: 'Opus · max' },
}
const FALLBACK = 'normal'

// Typing "@opus fix this" or "@hard ..." at the start of a prompt skips the judge.
const OVERRIDES: Record<string, string> = {
  easy: 'easy', normal: 'normal', hard: 'hard', extreme: 'extreme',
  sonnet: 'normal', opus: 'hard', max: 'extreme',
}
const OVERRIDE_RE = /^@(\w+)\s+/i

// Short follow-ups ("yes", "go ahead", "try again") keep the previous turn's tier
// instead of paying for another Haiku call.
const FOLLOWUP_MAX_CHARS = 24

const LOG_FILE = join(homedir(), '.claude', 'auto-router.log')

const JUDGE = `You rate how hard a user's request to an AI coding/work assistant is.
Reply with exactly one word:
easy    - quick lookup, short factual answer, tiny edit, rename, chit-chat
normal  - typical task: write or fix a small function, draft an email, summarize, simple planning
hard    - multi-file changes, debugging a tricky bug, design tradeoffs, longer analysis or writing
extreme - architecture of a whole system, deep research, security review, math/logic puzzles, very large or ambiguous projects

Request:
`

export const register: Register = on => {
  const texts = new Map<string, string>() // turnId -> prompt text
  const picked = new Map<string, Tier>() // turnId -> decision
  let lastTurnId: string | undefined

  on('turn.start', ($, e, next) => {
    texts.set(e.turnId, e.text)
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    // Only steer the main conversation, never subagents.
    if (e.agentId !== undefined) return yield* next(e)

    let tier = picked.get(e.turnId)
    if (!tier) {
      let text = (texts.get(e.turnId) ?? '').trim()
      // Continuations with no typed prompt keep the session's own settings.
      if (text.length === 0) return yield* next(e)

      let source = 'judge'
      const forced = text.match(OVERRIDE_RE)
      const previous = lastTurnId ? picked.get(lastTurnId) : undefined
      if (forced && OVERRIDES[forced[1]] !== undefined) {
        tier = TIERS[OVERRIDES[forced[1]]]
        text = text.slice(forced[0].length)
        source = 'override'
      } else if (forced) {
        tier = TIERS[OVERRIDES[forced[1].toLowerCase()]]
        text = text.slice(forced[0].length)
        source = 'override'
      } else if (previous && text.length < FOLLOWUP_MAX_CHARS) {
        tier = previous
        source = 'followup'
      } else {
        tier = TIERS[FALLBACK]!
        const r = await $.model.complete({
          model: 'haiku',
          prompt: JUDGE + text.slice(0, 4000),
          effort: 'low',
          maxTokens: 8,
          timeoutMs: 6000,
        })
        if (r.isAnswered) {
          const word = r.text.trim().toLowerCase().split(/\W+/)[0] ?? ''
          tier = TIERS[word] ?? tier
        }
      }

      picked.set(e.turnId, tier)
      texts.delete(e.turnId)
      lastTurnId = e.turnId
      appendFile(LOG_FILE, `${new Date().toISOString()} ${source} ${tier.label} ${JSON.stringify(text.slice(0, 80))}\n`)
      $.ui.status(`auto: ${tier.label}${source === 'judge' ? '' : ` (${source})`}`)
    }

    return yield* next({ ...e, model: tier.model, effort: tier.effort })
  })

  on('turn.complete', ($, e, next) => {
    picked.delete(e.turnId)
    return next(e)
  })
}
