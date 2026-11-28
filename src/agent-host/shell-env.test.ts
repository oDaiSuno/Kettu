// What an agent's own proxy does to the environment its process starts in, and what no proxy may
// ever do: carry this computer's own addresses, or leave an agent that asked for none with one.

import { describe, expect, it } from 'vitest'
import type { Env } from './find-command'
import {
  applyAgentProxy,
  applyProxy,
  clearProxyVars,
  EnvironmentService,
  noProxyValue,
  proxySummary,
} from './shell-env'

const LOOPBACK = 'localhost,127.0.0.1,::1,[::1]'

const shellEnv: Env = {
  PATH: '/usr/bin:/bin',
  HOME: '/Users/me',
  HTTP_PROXY: 'http://shell:8080',
  http_proxy: 'http://shell:8080',
  HTTPS_PROXY: 'http://shell:8080',
  https_proxy: 'http://shell:8080',
  ALL_PROXY: 'socks5://shell:1080',
  all_proxy: 'socks5://shell:1080',
  NO_PROXY: '.corp',
  no_proxy: '.corp',
}

describe('the addresses a proxy never carries', () => {
  it('keeps what the user wrote, then adds this computer, once each', () => {
    expect(noProxyValue('  .corp ,, 127.0.0.1 ')).toBe(`.corp,127.0.0.1,localhost,::1,[::1]`)
    expect(noProxyValue('')).toBe(LOOPBACK)
    expect(noProxyValue(LOOPBACK)).toBe(LOOPBACK)
  })

  it('holds at a second pass, so a value read back is the value written', () => {
    const once = noProxyValue('.corp')
    expect(noProxyValue(once)).toBe(once)
  })
})

describe('a proxy written into an environment', () => {
  it('replaces every proxy variable a shell set, in both cases, and ALL_PROXY too', () => {
    const env = applyProxy(
      shellEnv,
      { mode: 'custom', url: 'http://mine:3128', noProxy: '' },
      'darwin',
    )
    expect(env.HTTPS_PROXY).toBe('http://mine:3128')
    expect(env.https_proxy).toBe('http://mine:3128')
    expect(env.HTTP_PROXY).toBe('http://mine:3128')
    expect(env.ALL_PROXY).toBeUndefined()
    expect(env.all_proxy).toBeUndefined()
    expect(env.NO_PROXY).toBe(LOOPBACK)
    expect(env.PATH).toBe('/usr/bin:/bin')
  })

  it('leaves the environment alone while it follows it', () => {
    expect(applyProxy(shellEnv, { mode: 'environment' }, 'darwin')).toBe(shellEnv)
  })

  it('sets only the upper-case names on Windows, where the two would disagree', () => {
    const env = applyProxy(
      shellEnv,
      { mode: 'custom', url: 'http://mine:3128', noProxy: '' },
      'win32',
    )
    expect(env.HTTPS_PROXY).toBe('http://mine:3128')
    expect(env.https_proxy).toBeUndefined()
    expect(env.all_proxy).toBeUndefined()
  })

  it('clears them all, and nothing else', () => {
    const env = clearProxyVars(shellEnv, 'darwin')
    expect(env).toEqual({ PATH: '/usr/bin:/bin', HOME: '/Users/me' })
  })
})

describe('an agent’s own proxy', () => {
  it('changes nothing while the agent follows the global one', () => {
    expect(applyAgentProxy(shellEnv, undefined, 'darwin')).toBe(shellEnv)
  })

  it('takes every proxy variable away when the agent goes straight out', () => {
    const env = applyAgentProxy(shellEnv, { mode: 'direct' }, 'darwin')
    for (const name of Object.keys(shellEnv)) {
      if (name === 'PATH' || name === 'HOME') continue
      expect(env[name]).toBeUndefined()
    }
  })

  it('puts its own in place of the global one', () => {
    const env = applyAgentProxy(
      shellEnv,
      { mode: 'custom', url: 'http://a:1', noProxy: '.x' },
      'darwin',
    )
    expect(env.HTTPS_PROXY).toBe('http://a:1')
    expect(env.NO_PROXY).toBe(`.x,localhost,127.0.0.1,::1,[::1]`)
  })

  it('names its own without the credentials in its URL', () => {
    expect(proxySummary({ mode: 'environment' })).toBe('environment')
    expect(
      proxySummary({ mode: 'custom', url: 'http://me:hunter2@a.example:3128', noProxy: '' }),
    ).toBe('custom(a.example:3128)')
    expect(proxySummary({ mode: 'custom', url: 'not a url', noProxy: '' })).toBe('custom(invalid)')
  })
})

describe('the environment the agents start in', () => {
  const service = () => {
    const env = new EnvironmentService({
      platform: 'darwin',
      nodeRuntime: { command: 'node', env: {} },
      baseEnv: shellEnv,
    })
    env.setProxy({ mode: 'custom', url: 'http://global:3128', noProxy: '' })
    env.setAgentProxies({
      antigravity: { mode: 'direct' },
      'claude-code~work': { mode: 'custom', url: 'http://work:8080', noProxy: '.corp' },
    })
    return env
  }

  it('gives an agent that goes straight out no proxy at all, while its neighbours keep theirs', () => {
    const env = service()
    expect(env.agentEnv('antigravity').HTTPS_PROXY).toBeUndefined()
    expect(env.agentEnv('antigravity').http_proxy).toBeUndefined()
    expect(env.agentEnv('claude-code').HTTPS_PROXY).toBe('http://global:3128')
    expect(env.agentEnv('claude-code~work').HTTPS_PROXY).toBe('http://work:8080')
  })

  it('follows the global proxy for git, the terminal and Kettu itself', () => {
    const env = service()
    expect(env.agentEnv().HTTPS_PROXY).toBe('http://global:3128')
    expect(env.agentEnv().NO_PROXY).toBe(LOOPBACK)
  })

  it('says which way out an agent takes, for its start to record', () => {
    const env = service()
    expect(env.proxySource('antigravity')).toBe('proxy=agent:direct')
    expect(env.proxySource('claude-code~work')).toBe('proxy=agent:custom(work:8080)')
    expect(env.proxySource('claude-code')).toBe('proxy=global:custom(global:3128)')
  })
})
