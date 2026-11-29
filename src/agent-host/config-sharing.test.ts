// An added Google Antigravity agent reads the configuration the user already has: the rules,
// skills, MCP servers and plugins in `config/` are links into the gemini folder agy uses on this
// computer, while its sign-in, sessions and logs stay its own. The folder it shares is never
// written, and a real file the user put in the agent's own folder is never replaced.

import { createHash } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, readlink, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Platform } from '@shared/platform'
import { ANTIGRAVITY } from './agents/antigravity'
import { readShare, reconcileShare, type ShareInput } from './config-sharing'
import { tempFolder } from './testing/temp'

const platform: Platform = process.platform === 'win32' ? 'win32' : 'linux'

interface Fixture {
  home: string
  /** `~/.gemini`, the folder the user's own agy reads. */
  source: string
  /** The folder Kettu made for the added agent. */
  agent: string
  /** `<agent>/.gemini`, the folder its process takes with `--gemini-dir`. */
  target: string
}

/** A home whose agy has a configuration, and an added agent that has signed in and nothing else. */
async function fixture(options: { source?: boolean } = {}): Promise<Fixture> {
  const root = await tempFolder('kettu-agy-share-')
  const home = path.join(root, 'home')
  const source = path.join(home, '.gemini')
  const agent = path.join(root, 'agents', 'antigravity~work')
  const target = path.join(agent, '.gemini')
  await mkdir(path.join(target, 'antigravity-cli'), { recursive: true })
  if (options.source !== false) {
    await mkdir(path.join(source, 'config'), { recursive: true })
    await writeFile(path.join(source, 'config', 'AGENTS.md'), '# the rules I already use\n')
    await writeFile(path.join(source, 'config', 'skills.json'), '{}\n')
    await mkdir(path.join(source, 'antigravity-cli'), { recursive: true })
    await writeFile(path.join(source, 'antigravity-cli', 'antigravity-oauth-token'), 'mine\n')
  }
  return { home, source, agent, target }
}

function input(where: Fixture, enabled = true): ShareInput {
  return { def: ANTIGRAVITY, agentConfigDir: where.agent, enabled, home: where.home, platform }
}

/** Every file of a folder with its content, and every folder, as one line each. */
async function snapshot(folder: string): Promise<string> {
  const lines: string[] = []
  const walk = async (dir: string, prefix: string): Promise<void> => {
    const entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    )
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      const key = prefix === '' ? entry.name : `${prefix}/${entry.name}`
      if (entry.isDirectory()) {
        lines.push(`d ${key}`)
        await walk(full, key)
      } else if (entry.isFile()) {
        const hash = createHash('sha256')
          .update(await readFile(full))
          .digest('hex')
        lines.push(`f ${key} ${hash}`)
      } else {
        lines.push(`l ${key}`)
      }
    }
  }
  await walk(folder, '')
  return lines.join('\n')
}

const linkAt = (file: string): Promise<string | null> => readlink(file).catch(() => null)

describe('the configuration an added agent shares', () => {
  it('links the rules it reads into the agent, from the folder the user already has', async () => {
    const where = await fixture()

    const result = await reconcileShare(input(where))

    expect(result.changed).toEqual(['config'])
    expect(result.shared).toEqual(['config'])
    expect(await linkAt(path.join(where.target, 'config'))).toBe(path.join(where.source, 'config'))
    expect(await readFile(path.join(where.target, 'config', 'AGENTS.md'), 'utf8')).toBe(
      '# the rules I already use\n',
    )
  })

  it('leaves what it linked as it is on the next pass', async () => {
    const where = await fixture()
    await reconcileShare(input(where))
    const before = await linkAt(path.join(where.target, 'config'))

    const again = await reconcileShare(input(where))

    expect(again.changed).toEqual([])
    expect(again.shared).toEqual(['config'])
    expect(await linkAt(path.join(where.target, 'config'))).toBe(before)
  })

  it('reports without changing anything when the page reads it', async () => {
    const where = await fixture()

    const result = await readShare(input(where))

    expect(result.changed).toEqual([])
    expect(result.shared).toEqual([])
    expect(await linkAt(path.join(where.target, 'config'))).toBeNull()
  })

  it('starts no link when the harness has no configuration on this computer yet', async () => {
    const where = await fixture({ source: false })

    const result = await reconcileShare(input(where))

    expect(result.sourceMissing).toBe(true)
    expect(result.changed).toEqual([])
    expect(await linkAt(path.join(where.target, 'config'))).toBeNull()
  })

  it('keeps a folder the user put there, and says it is its own', async () => {
    const where = await fixture()
    await mkdir(path.join(where.target, 'config'), { recursive: true })
    await writeFile(path.join(where.target, 'config', 'AGENTS.md'), '# mine\n')

    const result = await reconcileShare(input(where))

    expect(result.changed).toEqual([])
    expect(result.own).toContainEqual({ name: 'config', why: 'real' })
    expect(await readFile(path.join(where.target, 'config', 'AGENTS.md'), 'utf8')).toBe('# mine\n')
  })

  it('leaves a link pointing where its user put it', async () => {
    const where = await fixture()
    const elsewhere = path.join(where.home, 'elsewhere')
    await mkdir(elsewhere, { recursive: true })
    await symlink(elsewhere, path.join(where.target, 'config'))

    const result = await reconcileShare(input(where))

    expect(result.changed).toEqual([])
    expect(result.own).toContainEqual({ name: 'config', why: 'elsewhere' })
    expect(await linkAt(path.join(where.target, 'config'))).toBe(elsewhere)
  })

  it('puts back a link that a moved folder left dangling', async () => {
    const where = await fixture()
    await symlink(path.join(where.home, 'gone', 'config'), path.join(where.target, 'config'))

    const result = await reconcileShare(input(where))

    expect(result.changed).toEqual(['config'])
    expect(await linkAt(path.join(where.target, 'config'))).toBe(path.join(where.source, 'config'))
  })

  it('takes the links away when sharing is turned off, and the folder it shared stays whole', async () => {
    const where = await fixture()
    await reconcileShare(input(where))
    const before = await snapshot(where.source)

    const result = await reconcileShare(input(where, false))

    expect(result.changed).toEqual(['config'])
    expect(await linkAt(path.join(where.target, 'config'))).toBeNull()
    expect(await snapshot(where.source)).toBe(before)
  })

  it('refuses to share a folder with itself', async () => {
    const where = await fixture()

    const result = await reconcileShare({ ...input(where), agentConfigDir: where.home })

    expect(result.refused).toBe('same-home')
    expect(result.changed).toEqual([])
  })

  it('keeps the sign-in and the sessions of the agent its own', async () => {
    const where = await fixture()

    const result = await reconcileShare(input(where))

    expect(result.own).toContainEqual({ name: 'antigravity-cli', why: 'real' })
    const appData = path.join(where.target, 'antigravity-cli')
    expect((await lstat(appData)).isDirectory()).toBe(true)
    expect(await linkAt(appData)).toBeNull()
  })
})
