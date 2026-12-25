import 'react-native-get-random-values'
import { Platform } from 'react-native'
import { nanoid } from 'nanoid'
import NoraViewModule, { type ProxySettings } from '@/modules/nora-view/src/NoraViewModule'
import { settings$ } from '@/states/settings'

const abortError = () => new DOMException('The operation was aborted.', 'AbortError')

/** Whether there is a proxy to go through, as the native side decides it. A component can observe it. */
export const usesProxy = () =>
  // Without a host, Android has no proxy, and iOS refuses to connect.
  settings$.proxyEnabled.get() && (Platform.OS === 'ios' || Boolean(settings$.proxyHost.get().trim()))

const proxySettings = (): ProxySettings => {
  const { proxyEnabled, proxyType, proxyHost, proxyPort, proxyUsername, proxyPassword } = settings$.peek()
  return { proxyEnabled, proxyType, proxyHost, proxyPort, proxyUsername, proxyPassword }
}

/** Runs a native request that is cancelled along with `signal`. */
const runNative = async <T>(
  signal: AbortSignal | null | undefined,
  run: (id: string, proxy: ProxySettings) => Promise<T>,
): Promise<T> => {
  if (signal?.aborted) throw abortError()
  const id = nanoid()
  const onAbort = () => { void NoraViewModule.abortWatchFetch?.(id).catch(() => {}) }
  signal?.addEventListener('abort', onAbort)
  try {
    const answer = await run(id, proxySettings())
    if (signal?.aborted) throw abortError()
    return answer
  } catch (error) {
    if (signal?.aborted) throw abortError()
    throw error
  } finally {
    signal?.removeEventListener('abort', onAbort)
  }
}

/** A request made by the native module, with the current proxy and no shared cookies. */
export const nativeWatchFetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
  const headers: Record<string, string> = {}
  new Headers(init.headers).forEach((value, name) => { headers[name] = value })
  const body = typeof init.body === 'string' ? init.body : null
  const answer = await runNative(init.signal, (id, proxy) =>
    NoraViewModule.watchFetch!(id, url, init.method ?? 'GET', headers, body, proxy))
  // Like desktop's feed transport: text/JSON, final URL, and unfiltered response headers.
  return {
    ok: answer.status >= 200 && answer.status < 300,
    status: answer.status,
    url: answer.url,
    headers: { get: (name: string) => answer.headers[name.toLowerCase()] ?? null },
    text: async () => answer.body,
    json: async () => JSON.parse(answer.body),
  } as unknown as Response
}

/** Downloads to a file through the proxy, and resolves to the file's size. */
export const nativeWatchDownload = (
  url: string,
  destination: string,
  headers: Record<string, string>,
  signal?: AbortSignal,
): Promise<number> =>
  runNative(signal, async (id, proxy) => {
    // Never directly instead.
    if (!NoraViewModule.watchDownload) throw new Error('Proxy feed downloads require an updated build.')
    return NoraViewModule.watchDownload(id, url, headers, destination, proxy)
  })
