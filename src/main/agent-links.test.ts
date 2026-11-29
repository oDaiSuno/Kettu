// Links inside an agent's folder, and the one safety valve of the shared configuration: removing
// an agent never reaches the configuration it shared. A link is only ever a pointer, so the folder
// that holds one can be removed whole without taking what it points at.

import { lstat, mkdir, readFile, readlink, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Platform } from '@shared/platform'
import { ANTIGRAVITY } from '../agent-host/agents/antigravity'
import { reconcileShare } from '../agent-host/config-sharing'
import { tempFolder } from '../agent-host/testing/temp'
import { AgentFolders } from './agent-folders'
import { detachLinks, linkEntry } from './agent-links'
import { SettingsStore } from './settings'

const platform: Platform = process.platform === 'win32' ? 'win32' : 'linux'

const linkAt = (file: string): Promise<string | null> => readlink(file).catch(() => null)

async function exists(file: string): Promise<boolean> {
  return lstat(file).then(
    () => true,
    () => false,
  )
}

/** A home whose agy has a configuration, and the store and folders of a host that runs in it. */
async function host(): Promise<{
  home: string
  source: string
  store: SettingsStore
  folders: AgentFolders
}> {
  const root = await tempFolder('kettu-agy-remove-')
  const home = path.join(root, 'home')
  const source = path.join(home, '.gemini', 'config')
  await mkdir(source, { recursive: true })
  await writeFile(path.join(source, 'AGENTS.md'), '# the rules I already use\n')
  const store = await SettingsStore.load(path.join(root, 'data'))
  const folders = new AgentFolders(store, path.join(root, 'agents'), (folder) =>
    rm(folder, { recursive: true, force: true }),
  )
  return { home, source, store, folders }
}

describe('detaching what an agent links', () => {
  it('removes the links and nothing else', async () => {
    const folder = await tempFolder('kettu-links-')
    await writeFile(path.join(folder, 'real.txt'), 'mine\n')
    await mkdir(path.join(folder, 'real-folder'))
    const target = path.join(folder, 'target')
    await mkdir(target)
    await linkEntry(target, path.join(folder, 'link'), platform)
    await linkEntry(target, path.join(folder, 'folder-link'), platform)

    const removed = await detachLinks(folder)

    expect(removed.sort()).toEqual(['folder-link', 'link'])
    expect(await readFile(path.join(folder, 'real.txt'), 'utf8')).toBe('mine\n')
    expect((await lstat(path.join(folder, 'real-folder'))).isDirectory()).toBe(true)
    expect(await exists(target)).toBe(true)
  })

  it('refuses to put a link where a file of the user is', async () => {
    const folder = await tempFolder('kettu-links-')
    const source = path.join(folder, 'source')
    await mkdir(source)
    await writeFile(path.join(folder, 'mine.txt'), 'mine\n')

    await expect(linkEntry(source, path.join(folder, 'mine.txt'), platform)).rejects.toThrow(
      'is not a link',
    )
    expect(await readFile(path.join(folder, 'mine.txt'), 'utf8')).toBe('mine\n')
  })
})

describe('removing an agent that shared its configuration', () => {
  it('leaves the configuration it shared exactly as it was', async () => {
    const { home, source, store, folders } = await host()
    const id = await folders.add('antigravity', 'Work', 'shared', null)
    const agent = store.get().addedAgents[0]!
    await reconcileShare({
      def: ANTIGRAVITY,
      agentConfigDir: agent.configDir,
      enabled: true,
      home,
      platform,
    })
    const share = path.join(agent.configDir, '.gemini', 'config')
    expect(await linkAt(share)).toBe(path.join(home, '.gemini', 'config'))

    await folders.remove(id, true)

    expect(await exists(agent.configDir)).toBe(false)
    expect(await readdir(source)).toEqual(['AGENTS.md'])
    expect(await readFile(path.join(source, 'AGENTS.md'), 'utf8')).toBe(
      '# the rules I already use\n',
    )
  })

  it('unlinks when the folder stays, and keeps what the user put in it', async () => {
    const { home, store, folders } = await host()
    const id = await folders.add('antigravity', 'Work', 'shared', null)
    const agent = store.get().addedAgents[0]!
    await reconcileShare({
      def: ANTIGRAVITY,
      agentConfigDir: agent.configDir,
      enabled: true,
      home,
      platform,
    })
    await writeFile(path.join(agent.configDir, 'keep.txt'), 'mine\n')

    await folders.remove(id, false)

    expect(await exists(agent.configDir)).toBe(true)
    expect(await linkAt(path.join(agent.configDir, '.gemini', 'config'))).toBeNull()
    expect(await readFile(path.join(agent.configDir, 'keep.txt'), 'utf8')).toBe('mine\n')
  })
})
