// Links inside an agent's folder: the only place that creates or removes a link, so every path
// that touches one shares what a link is and what it is not. A link is never followed to write or
// delete what it names; a real file or folder in its place is never replaced.

import { randomUUID } from 'node:crypto'
import { lstat, readdir, readlink, rename, stat, symlink, unlink } from 'node:fs/promises'
import path from 'node:path'
import type { Platform } from '@shared/platform'

/** What sits at a path that an agent's folder may hold in place of a configuration entry. */
export type LinkProbe =
  { kind: 'missing' } | { kind: 'link'; target: string; live: boolean } | { kind: 'entry' }

/** The temporary name a link is made under before it takes the entry's own name. */
const TEMPORARY_PREFIX = '.kettu-link-'

function paths(platform: Platform): path.PlatformPath {
  return platform === 'win32' ? path.win32 : path.posix
}

function caseFold(value: string, platform: Platform): string {
  return platform === 'win32' ? value.toLowerCase() : value
}

/**
 * Where a link points, as an absolute path. Windows hands back a junction's target with a `\\?\`
 * prefix, and a relative target is read from the folder the link sits in.
 */
function targetOf(link: string, file: string, platform: Platform): string {
  const pathsOf = paths(platform)
  const cleaned = link.startsWith('\\\\?\\') ? link.slice(4) : link
  return pathsOf.isAbsolute(cleaned)
    ? pathsOf.normalize(cleaned)
    : pathsOf.resolve(pathsOf.dirname(file), cleaned)
}

/** What is at `file`: a link to where, whether that still exists, or a real entry of the folder. */
export async function probeEntry(file: string, platform: Platform): Promise<LinkProbe> {
  const link = await readlink(file).catch(() => null)
  if (link !== null) {
    const target = targetOf(link, file, platform)
    const live = await stat(target).then(
      () => true,
      () => false,
    )
    return { kind: 'link', target, live }
  }
  const exists = await lstat(file).then(
    () => true,
    () => false,
  )
  return exists ? { kind: 'entry' } : { kind: 'missing' }
}

function isTemporary(name: string): boolean {
  return name.startsWith(TEMPORARY_PREFIX)
}

/** Names of what a folder holds, without the links an interrupted pass left behind; null if none. */
export async function readNames(folder: string): Promise<string[] | null> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => null)
  if (entries === null) return null
  return entries.map((entry) => entry.name).filter((name) => !isTemporary(name))
}

/** Removes the links an interrupted pass left under a temporary name. */
export async function cleanTemporaries(folder: string): Promise<void> {
  const names = await readdir(folder).catch(() => null)
  if (names === null) return
  for (const name of names) {
    if (isTemporary(name)) await unlink(path.join(folder, name)).catch(() => {})
  }
}

/**
 * Points `file` at `target`, replacing a link of any kind: the new link is made under a temporary
 * name and renamed over the entry, so no reader ever sees it half made. A real file or folder in
 * its place is refused rather than replaced, which keeps what the user put there.
 */
export async function linkEntry(target: string, file: string, platform: Platform): Promise<void> {
  const probe = await probeEntry(file, platform)
  if (probe.kind === 'entry') throw new Error(`${path.basename(file)} is not a link`)
  const directory = (await stat(target)).isDirectory()
  const pathsOf = paths(platform)
  const temporary = pathsOf.join(
    pathsOf.dirname(file),
    `${TEMPORARY_PREFIX}${randomUUID().slice(0, 8)}`,
  )
  await symlink(target, temporary, platform === 'win32' && directory ? 'junction' : 'file')
  try {
    await rename(temporary, file)
  } catch {
    // Windows refuses to rename over an entry: take the old link away, then put the new one in.
    await unlink(file).catch(() => {})
    await rename(temporary, file).catch(async (error) => {
      await unlink(temporary).catch(() => {})
      throw error
    })
  }
}

/** Removes every link a folder holds, and nothing else; what they point at is left as it is. */
export async function detachLinks(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => null)
  if (entries === null) return []
  const removed: string[] = []
  for (const entry of entries) {
    const file = path.join(folder, entry.name)
    const link = await readlink(file).catch(() => null)
    if (link === null) continue
    await unlink(file).catch(() => {})
    removed.push(entry.name)
  }
  return removed
}

/** Whether `file` lies beyond `root`: inside a folder of it, never the folder itself. */
export function isInside(root: string, file: string, platform: Platform): boolean {
  const pathsOf = paths(platform)
  const beyond = pathsOf.relative(
    caseFold(pathsOf.resolve(root), platform),
    caseFold(pathsOf.resolve(file), platform),
  )
  return beyond !== '' && !beyond.startsWith('..') && !pathsOf.isAbsolute(beyond)
}

/** Whether two paths name the same folder, as the platform compares them. */
export function sameFolder(left: string, right: string, platform: Platform): boolean {
  const pathsOf = paths(platform)
  return caseFold(pathsOf.resolve(left), platform) === caseFold(pathsOf.resolve(right), platform)
}
