import { nativeWatchFetch, usesProxy } from '@/lib/native-watch-fetch'

/** Also for the app's own requests. React Native's fetch connects directly, so with a proxy on the native module makes the request. */
export const watchFetch = async (url: string, init: RequestInit = {}): Promise<Response> =>
  usesProxy() ? nativeWatchFetch(url, init) : fetch(url, init)
