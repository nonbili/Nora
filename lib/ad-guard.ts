import { observable } from '@legendapp/state'
import { Asset } from 'expo-asset'

/**
 * Source of the feed ad guard (`content/ad-guard.ts`). Pinterest and X load their first
 * page of posts before the main content script is in, so the guard rides in the
 * document-start chain.
 */
export const adGuardScript$ = observable('')

export const loadAdGuardScript = async () => {
  if (adGuardScript$.get()) {
    return
  }
  const [{ localUri }] = await Asset.loadAsync(require('../assets/scripts/ad-guard.bjs'))
  if (!localUri) {
    return
  }
  const res = await fetch(localUri)
  adGuardScript$.set(await res.text())
}
