// An added agent's configuration, shared with the folder the user already has: the entries the
// harness reads are links into that folder, and everything else stays the agent's own. The folder
// it shares is only ever read, and a real file or folder in the agent's own is never replaced.

import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import type { AgentShareResult, AgentShareWhy } from '@shared/agent-host'
import type { Platform } from '@shared/platform'
import {
  cleanTemporaries,
  detachLinks,
  isInside,
  linkEntry,
  probeEntry,
  readNames,
  sameFolder,
} from '../main/agent-links'
import type { AgentDefinition, ConfigShare } from './catalog'
import { harnessHome } from './harness-home'

export interface ShareInput {
  def: AgentDefinition
  /** The folder the agent's harness takes, as the settings hold it; null at the harness's own. */
  agentConfigDir: string | null
  enabled: boolean
  home: string
  platform: Platform
  /** Reports what it finds without changing anything, for the agent's page. */
  readOnly?: boolean
}

/** Names the system drops into a folder, which are never part of a configuration. */
const NOT_CONFIGURATION = new Set(['.DS_Store', 'desktop.ini'])

/** The entries of the folder that the agent gets links for, by the harness's own rule. */
function sharedNames(policy: ConfigShare, names: readonly string[]): string[] {
  const listed = new Set(policy.entries)
  return names.filter(
    (name) =>
      !NOT_CONFIGURATION.has(name) &&
      (policy.mode === 'only' ? listed.has(name) : !listed.has(name)),
  )
}

function reasonOf(error: unknown): string {
  return (error as NodeJS.ErrnoException).code ?? (error as Error).message
}

/**
 * Brings an agent's folder to what the harness asks for: a link for each configuration entry it
 * shares, nothing at all for the ones it keeps, and the links gone once sharing is off. It runs
 * before each start, so a link a user removed, or one whose folder moved, comes back.
 */
export async function reconcileShare(input: ShareInput): Promise<AgentShareResult> {
  const { def, agentConfigDir, enabled, home, platform, readOnly = false } = input
  const result: AgentShareResult = {
    enabled,
    source: null,
    shared: [],
    own: [],
    changed: [],
    failures: [],
    sourceMissing: false,
    refused: null,
  }
  if (!def.configShares) return result
  const paths = platform === 'win32' ? path.win32 : path.posix
  // A flag harness's default agent takes no folder of its own, so the folder the user already has
  // is the harness's own, and the agent's is the same folder under the folder Kettu gave it.
  const source = harnessHome(def, null, home, platform)
  const target = harnessHome(def, agentConfigDir, home, platform)
  result.source = source
  if (sameFolder(source, target, platform)) {
    result.refused = 'same-home'
    return result
  }
  if (isInside(source, target, platform) || isInside(target, source, platform)) {
    result.refused = 'nested'
    return result
  }

  if (!enabled) {
    if (!readOnly) result.changed = await detachLinks(target)
    await describe(target, result, platform)
    return result
  }

  const names = await readNames(source)
  if (names === null) {
    result.sourceMissing = true
    return result
  }
  if (!readOnly) {
    await mkdir(target, { recursive: true, mode: 0o700 })
    await cleanTemporaries(target)
  }
  for (const name of sharedNames(def.configShares, names).sort()) {
    const from = paths.join(source, name)
    const to = paths.join(target, name)
    const probe = await probeEntry(to, platform)
    if (probe.kind === 'entry') continue
    if (probe.kind === 'link') {
      if (sameFolder(probe.target, from, platform)) {
        result.shared.push(name)
        continue
      }
      // A link that still works points where its user put it; one that does not, and carries the
      // entry's name, is a link this pass or an earlier one made and left behind.
      if (probe.live || paths.basename(probe.target) !== name) continue
    }
    if (readOnly) continue
    try {
      await linkEntry(from, to, platform)
      result.changed.push(name)
      result.shared.push(name)
    } catch (error) {
      result.failures.push({ name, reason: reasonOf(error) })
    }
  }
  const shared = new Set(result.shared)
  await describe(target, result, platform, shared)
  return result
}

/** What a pass would find, without changing anything: the agent's page reads this. */
export function readShare(input: ShareInput): Promise<AgentShareResult> {
  return reconcileShare({ ...input, readOnly: true })
}

/** Lists what the agent's own folder holds besides the entries it shares. */
async function describe(
  target: string,
  result: AgentShareResult,
  platform: Platform,
  shared: ReadonlySet<string> = new Set(),
): Promise<void> {
  const names = await readNames(target)
  if (names === null) return
  for (const name of names.sort()) {
    if (shared.has(name)) continue
    const probe = await probeEntry(path.join(target, name), platform)
    const why: AgentShareWhy =
      probe.kind === 'link' ? (probe.live ? 'elsewhere' : 'dangling') : 'real'
    result.own.push({ name, why })
  }
}
