// The configuration folder of each harness, as the harness itself resolves it. Google Antigravity
// reads the rules, skills and MCP servers it applies everywhere from `config/` of its gemini
// folder, which is what its page and an added agent's shared configuration both name.

import { access, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Platform } from '@shared/platform'
import { configLocations } from './agent-details'
import { tempFolder } from './testing/temp'

const platform: Platform = process.platform === 'win32' ? 'win32' : 'linux'
const p = platform === 'win32' ? path.win32 : path.posix

const nothingSet = (): string | undefined => undefined

describe("Antigravity's configuration", () => {
  it('names the config folder it reads its global rules from', async () => {
    const home = await tempFolder('kettu-agy-home-')
    const config = p.join(home, '.gemini', 'config')
    await mkdir(config, { recursive: true })
    await writeFile(p.join(config, 'AGENTS.md'), '# the rules I already use\n')

    const locations = configLocations('antigravity', nothingSet, home, platform)
    const folder = locations.find((location) => location.id === 'folder')
    const settings = locations.find((location) => location.id === 'settings')
    const instructions = locations.find((location) => location.id === 'instructions')

    expect(folder?.candidates[0]).toBe(config)
    expect(settings?.candidates[0]).toBe(
      p.join(home, '.gemini', 'antigravity-cli', 'settings.json'),
    )
    expect(instructions?.candidates).toEqual([
      p.join(config, 'GEMINI.md'),
      p.join(config, 'AGENTS.md'),
    ])
    // The path the page points at is where the rules really are, not one worked out beside it.
    const candidates = instructions?.candidates ?? []
    const found = await Promise.all(
      candidates.map((candidate) =>
        access(candidate).then(
          () => true,
          () => false,
        ),
      ),
    )
    expect(candidates.filter((_, index) => found[index])).toEqual([p.join(config, 'AGENTS.md')])
  })

  it('reads an added agent from the gemini folder of its own', async () => {
    const home = await tempFolder('kettu-agy-chosen-')
    const agent = p.join(home, '.kettu', 'agents', 'antigravity~work')

    const locations = configLocations('antigravity', nothingSet, home, platform, agent)

    expect(locations.find((location) => location.id === 'folder')?.candidates[0]).toBe(
      p.join(agent, '.gemini', 'config'),
    )
    expect(locations.find((location) => location.id === 'instructions')?.candidates).toEqual([
      p.join(agent, '.gemini', 'config', 'GEMINI.md'),
      p.join(agent, '.gemini', 'config', 'AGENTS.md'),
    ])
  })
})
