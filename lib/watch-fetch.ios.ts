import NoraViewModule from '@/modules/nora-view/src/NoraViewModule'
import { nativeWatchFetch } from '@/lib/native-watch-fetch'
import { settings$ } from '@/states/settings'

/** Feed pages and JSON use a native session with the current proxy and no shared cookies. */
export const watchFetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
  // Older native builds can still fetch directly when no proxy was requested.
  if (!NoraViewModule.watchFetch) {
    if (settings$.proxyEnabled.peek()) throw new Error('Proxy feed requests require an updated iOS build.')
    return fetch(url, init)
  }
  return nativeWatchFetch(url, init)
}
