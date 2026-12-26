import { Modal, Pressable, ScrollView, View } from 'react-native'
import { NouText } from '../NouText'
import { t } from 'i18next'
import { useCallback, useEffect, useRef, useState } from 'react'
import { clsx, isIos } from '@/lib/utils'
import { useValue } from '@legendapp/state/react'
import { ui$ } from '@/states/ui'
import { tabs$ } from '@/states/tabs'
import { NouButton } from '../button/NouButton'
import { NoraView } from '@/modules/nora-view'
import { webRtcGuardScript$ } from '@/lib/webrtc'
import { composeDocumentStartScript, youTubeGuardScript$ } from '@/lib/youtube-guard'
import { adGuardScript$ } from '@/lib/ad-guard'
import { settings$ } from '@/states/settings'
import { delay } from 'es-toolkit'
import { getUserAgent } from '@/lib/useragent'
import { executeWebviewJavaScriptQuietly, savePageFile } from '@/lib/webview'
import { normalizeDownloadUrl } from '@/content/download'

const userAgent = getUserAgent(isIos ? 'ios' : 'android')

type DownloadItem = {
  url: string
  fileName?: string
}

type DownloadOption = {
  kind: 'all' | 'photo' | 'video' | 'hd-without-audio' | 'standard-with-audio'
  // How many files, or which one of them.
  count?: number
  // Either one file, named as the message says, or several with names of their own.
  url?: string
  items?: DownloadItem[]
}

// The page knows nothing of the app's language, so it only tells what an option is.
const describeOption = ({ kind, count }: DownloadOption): { label: string; description?: string } => {
  switch (kind) {
    case 'all':
      return { label: t('downloadVideo.allFiles', { total: count }) }
    case 'photo':
      return { label: t('downloadVideo.photo', { number: count }) }
    case 'video':
      return { label: t('downloadVideo.video', { number: count }) }
    case 'hd-without-audio':
      return { label: t('downloadVideo.hdWithoutAudio'), description: t('downloadVideo.hdWithoutAudioHint') }
    case 'standard-with-audio':
      return { label: t('downloadVideo.standardWithAudio'), description: t('downloadVideo.standardWithAudioHint') }
  }
}

type DownloadWebview = {
  loadUrl: (url: string) => Promise<unknown> | unknown
  download: (url: string, fileName?: string) => Promise<unknown> | unknown
  saveFile: (content: string, fileName: string, mimeType?: string) => Promise<unknown> | unknown
  savePageFile?: (fileId: string, fileName: string, mimeType?: string) => Promise<unknown> | unknown
  executeJavaScript?: (script: string) => Promise<unknown> | unknown
}

export const DownloadVideoModal: React.FC<{ contentJs: string }> = ({ contentJs }) => {
  const currentUrl = useValue(ui$.downloadVideoModalUrl)
  const inspectable = useValue(settings$.inspectable)
  const protectWebRtcIp = useValue(settings$.protectWebRtcIp)
  const webRtcGuardScript = useValue(webRtcGuardScript$)
  const youTubeGuardScript = useValue(youTubeGuardScript$)
  // It is also what sees X's answer about a post, which can come before the main script is in.
  const adGuardScript = useValue(adGuardScript$)
  // Parsed with the cookies of the tab it is opened from, as a page may need its login.
  const profile = useValue(tabs$.currentTab)?.profile || 'default'
  const onClose = () => ui$.downloadVideoModalUrl.set('')
  const [title, setTitle] = useState('')
  const [downloadOptions, setDownloadOptions] = useState<DownloadOption[]>([])
  const [fileName, setFileName] = useState('')
  const nativeRef = useRef<DownloadWebview | null>(null)
  const parsingStartedRef = useRef(false)
  const parsingTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const loadRequestRef = useRef(0)
  const loadedUrlRef = useRef('')

  const downloadVideoModalOpen = !!currentUrl

  const parseVideoUrl = useCallback((force = false) => {
    const webview = nativeRef.current
    if (!webview || (!force && parsingStartedRef.current)) {
      return
    }

    parsingStartedRef.current = true
    setTitle(t('downloadVideo.parsing'))
    clearTimeout(parsingTimerRef.current)
    parsingTimerRef.current = setTimeout(() => {
      setTitle(t('downloadVideo.notFound'))
      parsingStartedRef.current = false
    }, 20000)
    void executeWebviewJavaScriptQuietly(
      webview,
      `
        (function() {
          function emitVideoNotFound(reason) {
            if (window.NoraI && typeof window.NoraI.onMessage === 'function') {
              window.NoraI.onMessage(JSON.stringify({ type: 'video-not-found', data: { reason: reason } }));
            }
          }
          if (window.Nora && typeof window.Nora.getVideoUrl === 'function') {
            Promise.resolve(window.Nora.getVideoUrl()).catch(function() {
              emitVideoNotFound('parse-error');
            });
          } else {
            emitVideoNotFound('nora-not-ready');
          }
        })();
      `,
    )
  }, [])

  useEffect(() => () => clearTimeout(parsingTimerRef.current), [])

  const loadDownloadUrl = useCallback(
    (webview: DownloadWebview, targetUrl: string) => {
      const url = normalizeDownloadUrl(targetUrl)
      if (!url) {
        return
      }

      const requestId = ++loadRequestRef.current
      const timer = setTimeout(() => {
        if (nativeRef.current !== webview || loadRequestRef.current !== requestId || !ui$.downloadVideoModalUrl.peek()) {
          return
        }

        void Promise.resolve(webview.loadUrl(url)).catch((error) => {
          if (nativeRef.current !== webview) {
            return
          }
          console.warn('[DownloadVideoModal] loadUrl failed', error)
        })
      }, 0)

      return () => clearTimeout(timer)
    },
    [],
  )

  useEffect(() => {
    if (!downloadVideoModalOpen) {
      clearTimeout(parsingTimerRef.current)
      loadRequestRef.current += 1
      nativeRef.current = null
      setTitle(t('downloadVideo.loading'))
      loadedUrlRef.current = ''
      setFileName('')
      setDownloadOptions([])
      parsingStartedRef.current = false
    }
  }, [downloadVideoModalOpen])

  useEffect(() => {
    const webview = nativeRef.current
    if (webview && currentUrl) {
      return loadDownloadUrl(webview, currentUrl)
    }
  }, [currentUrl, downloadVideoModalOpen, loadDownloadUrl])

  const setWebviewRef = useCallback(
    (webview: DownloadWebview | null) => {
      nativeRef.current = webview
      if (webview && currentUrl) {
        loadDownloadUrl(webview, currentUrl)
      }
    },
    [currentUrl, loadDownloadUrl],
  )

  if (!downloadVideoModalOpen) {
    return null
  }

  const onLoad = async (e: { nativeEvent: any }) => {
    const value = e.nativeEvent.url
    if (value) {
      loadedUrlRef.current = value
    }
    parseVideoUrl()
  }

  const onMessage = async (e: { nativeEvent: { payload: string | object } }) => {
    const { payload } = e.nativeEvent
    const { type, data } = typeof payload == 'string' ? JSON.parse(payload) : payload
    switch (type) {
      case '[content]':
      case '[kotlin]':
        console.log(type, data)
        break
      case 'onload':
        if (loadedUrlRef.current) {
          parseVideoUrl()
        }
        break
      case 'download':
        clearTimeout(parsingTimerRef.current)
        setTitle(t('downloadVideo.downloading'))
        nativeRef.current?.download(data.url, data.fileName)
        await delay(500)
        onClose()
        break
      case 'save-file':
        clearTimeout(parsingTimerRef.current)
        setTitle(t('downloadVideo.downloading'))
        savePageFile(nativeRef.current, { ...data, mimeType: data.mimeType || 'video/mp4' })
        await delay(500)
        onClose()
        break
      case 'download-options':
        clearTimeout(parsingTimerRef.current)
        setFileName(data.fileName || '')
        setDownloadOptions(data.options || [])
        setTitle(data.options?.some((option: DownloadOption) => option.items) ? t('downloadVideo.chooseFiles') : t('downloadVideo.chooseQuality'))
        break
      case 'redirect':
        clearTimeout(parsingTimerRef.current)
        // The page had no video, parsing starts over on the page it points to.
        parsingStartedRef.current = false
        setTitle(t('downloadVideo.loading'))
        nativeRef.current?.loadUrl(data.url)
        break
      case 'video-not-found':
        // Native history/load events can precede injection. Don't lock out the
        // later content-script onload event when Nora wasn't available yet.
        if (data?.reason === 'nora-not-ready') {
          parsingStartedRef.current = false
          setTitle(t('downloadVideo.loading'))
          break
        }
        clearTimeout(parsingTimerRef.current)
        setTitle(data?.reason === 'no-media' ? t('downloadVideo.noMedia') : t('downloadVideo.notFound'))
        break
    }
  }

  return (
    <Modal transparent visible onRequestClose={onClose}>
      <View className={clsx('flex-1 items-center justify-center')}>
        <Pressable className="absolute inset-0 bg-gray-600/80" onPress={onClose} />
        <View className="rounded-lg bg-white py-6 dark:bg-gray-950 px-4 w-screen h-[75%]">
          <NouText className="text-lg font-semibold mb-4">{title}</NouText>
          <View className="flex-1">
            <View className={clsx('flex-1', downloadOptions.length && 'hidden')}>
              <NoraView
                ref={setWebviewRef}
                className="bg-white"
                style={{ flex: 1 }}
                scriptOnStart={contentJs}
                scriptOnDocumentStart={composeDocumentStartScript(protectWebRtcIp && webRtcGuardScript, youTubeGuardScript, adGuardScript)}
                useragent={userAgent}
                onLoad={onLoad}
                onMessage={onMessage}
                inspectable={inspectable}
                profile={profile}
              />
              <View className="mt-3 flex-row justify-end">
                <NouButton variant="outline" size="1" onPress={() => parseVideoUrl(true)}>
                  {t('downloadVideo.retry')}
                </NouButton>
              </View>
            </View>
            {downloadOptions.length ? (
              <ScrollView contentContainerClassName="gap-3">
                {downloadOptions.map((option) => {
                  const { label, description } = describeOption(option)
                  return (
                    <View key={label} className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-700 dark:bg-zinc-900 gap-3">
                      <View className="gap-1">
                        <NouText className="font-semibold">{label}</NouText>
                        {description ? <NouText className="text-sm text-zinc-600 dark:text-zinc-400">{description}</NouText> : null}
                      </View>
                      <NouButton
                        onPress={async () => {
                          setTitle(t('downloadVideo.downloading'))
                          const items = option.items ?? (option.url ? [{ url: option.url, fileName: fileName || undefined }] : [])
                          for (const item of items) nativeRef.current?.download(item.url, item.fileName)
                          await delay(500)
                          onClose()
                        }}
                      >
                        {t('modals.downloadTab')}
                      </NouButton>
                    </View>
                  )
                })}
              </ScrollView>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  )
}
