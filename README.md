# auto-router

A Claude Code mod that picks the model and effort for each prompt.
A quick Haiku call rates the prompt (easy / normal / hard / extreme), then:

| Rating | Model | Effort |
|---|---|---|
| easy | Sonnet | low |
| normal | Sonnet | medium |
| hard | Opus | high |
| extreme | Opus | max |

Edit the `TIERS` block in `hooks/register.ts` to change this.

Start a prompt with `@opus`, `@sonnet`, `@max` or a rating like `@hard` to skip the judge. Short follow-ups such as "yes" or "try again" keep the previous turn's pick. Each decision is logged to `~/.claude/auto-router.log`.

## Install
`/plugin install auto-router --marketplace DemeedS/claude-auto-router`
