// Where a harness keeps its own configuration: the folder its launch points it at, and the one an
// added agent gets of its own. Everything that has to name that folder asks here, so a path is
// never worked out twice and never from a guess.

import path from 'node:path'
import type { Platform } from '@shared/platform'
import type { HarnessId } from '@shared/thread'
import type { AgentDefinition } from './catalog'

/** The folder each harness keeps its configuration in, under whichever folder it is given. */
const HARNESS_HOMES: Partial<Record<HarnessId, string>> = {
  'claude-code': '.claude',
  codex: '.codex',
  deepseek: '.dsh',
  codebuddy: '.codebuddy',
  antigravity: '.gemini',
}

/**
 * The harness's configuration folder: the agent's own when it has one, and the harness's folder
 * under `home` otherwise. A harness that moves its folder with a launch flag (`agy` and
 * `--gemini-dir`) keeps it in a folder of the flag's `under` name inside whichever parent it got.
 */
export function harnessHome(
  def: Pick<AgentDefinition, 'id'>,
  agentConfigDir: string | null,
  home: string,
  platform: Platform,
): string {
  const paths = platform === 'win32' ? path.win32 : path.posix
  const folder = HARNESS_HOMES[def.id]
  if (!folder) throw new Error(`${def.id} has no home folder`)
  return paths.join(agentConfigDir ?? home, folder)
}

/**
 * The folder an added agent's links are made in, by its harness: the folder its process reads its
 * configuration from, which a removal clears of links before the folder goes.
 */
export function addedAgentHome(
  harness: HarnessId,
  configDir: string,
  home: string,
  platform: Platform,
): string {
  return harnessHome({ id: harness }, configDir, home, platform)
}
