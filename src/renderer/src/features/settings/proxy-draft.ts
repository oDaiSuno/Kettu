/** A proxy being typed, before it is a setting: the URL, and the hosts that skip it. */
export interface ProxyDraft {
  url: string
  noProxy: string
}

/** A proxy URL as the field accepts one: a scheme Kettu hands the agents, then an address. */
export const PROXY_URL = /^(https?|socks[45]?):\/\/[^\s]+$/i

export function isProxyUrl(value: string): boolean {
  return PROXY_URL.test(value.trim())
}
