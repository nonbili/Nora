import { useEffect, useRef, useState } from 'react'
import { Alert, Keyboard, Platform, Pressable, ScrollView, Switch, TextInput, View, useWindowDimensions } from 'react-native'
import { MaterialIcons } from '@/components/icons'
import * as DocumentPicker from 'expo-document-picker'
import { File } from 'expo-file-system'
import { useValue } from '@legendapp/state/react'
import { t } from 'i18next'
import { BaseCenterModal } from './BaseCenterModal'
import { NouButton } from '../button/NouButton'
import { NouText } from '../NouText'
import { nIf } from '@/lib/utils'
import {
  buildUserScriptExecutionSource,
  isUserScriptExcludedResult,
  matchesAnyExcludeGlob,
  parseUserscriptMetadata,
  sanitizeExcludeGlobs,
  sanitizeHostGlobs,
  stripUserscriptMetadata,
  type CustomUserScript,
} from '@/lib/user-styles'
import { userStyles$ } from '@/states/user-styles'
import { showToast } from '@/lib/toast'
import { ui$ } from '@/states/ui'
import { tabs$ } from '@/states/tabs'
import { executeWebviewJavaScript } from '@/lib/webview'
import { useTwColor } from '@/lib/theme'

const textInputCls =
  'rounded-2xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-4 py-4 text-zinc-900 dark:text-white'
const secondaryActionCls =
  'h-10 flex-row items-center gap-2 rounded-xl border border-zinc-300 bg-white px-3 active:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:active:bg-zinc-800'
const destructiveActionCls =
  'h-10 w-10 items-center justify-center rounded-xl border border-red-200 bg-red-50 active:bg-red-100 dark:border-red-900/60 dark:bg-red-950/30 dark:active:bg-red-950/50'

type DraftState = {
  id: string | null
  name: string
  enabled: boolean
  hostGlobsText: string
  excludeGlobsText: string
  pinToHeader: boolean
  js: string
}

const createDraft = (script?: CustomUserScript | null): DraftState => {
  if (!script) {
    return {
      id: null,
      name: '',
      enabled: true,
      hostGlobsText: '',
      excludeGlobsText: '',
      pinToHeader: false,
      js: '',
    }
  }

  return {
    id: script.id,
    name: script.name,
    enabled: script.enabled,
    hostGlobsText: script.hostGlobs.join(', '),
    excludeGlobsText: (script.excludeGlobs || []).join(', '),
    pinToHeader: script.pinToHeader,
    js: script.js,
  }
}

async function readPickedScript(result: DocumentPicker.DocumentPickerResult) {
  if (result.canceled) {
    return ''
  }

  const asset = result.assets?.[0] as (DocumentPicker.DocumentPickerAsset & { file?: File }) | undefined
  if (!asset) {
    return ''
  }

  if (asset.file && typeof asset.file.text === 'function') {
    return asset.file.text()
  }

  return new File(asset.uri).text()
}

export const UserScriptEditModal = ({ inline = false }: { inline?: boolean }) => {
  const tw = useTwColor()
  const open = useValue(ui$.userScriptModalOpen)
  const editingId = useValue(ui$.editingUserScriptId)
  const webview = useValue(ui$.webview)
  const [draft, setDraft] = useState<DraftState | null>(null)
  const draftKeyRef = useRef<string | null>(null)
  const [keyboardHeight, setKeyboardHeight] = useState(0)
  const { height: windowHeight } = useWindowDimensions()
  const editorHeight =
    keyboardHeight > 0 && Platform.OS !== 'web'
      ? Math.max(140, Math.min(300, windowHeight - keyboardHeight - 260))
      : 300
  const keyboardAvoidingClassName = keyboardHeight > 0 && Platform.OS !== 'web' ? 'w-full items-center' : undefined

  useEffect(() => {
    const draftKey = open ? editingId || 'new' : 'closed'
    if (draftKeyRef.current === draftKey) {
      return
    }
    draftKeyRef.current = draftKey

    if (!open) {
      setDraft(null)
      return
    }

    if (editingId) {
      const script = userStyles$.customScripts.get().find((s): s is CustomUserScript => Boolean(s) && s.id === editingId)
      setDraft(createDraft(script))
    } else {
      setDraft(createDraft())
    }
  }, [open, editingId])

  useEffect(() => {
    if (Platform.OS === 'web') {
      return
    }

    const showSub = Keyboard.addListener('keyboardDidShow', (event) => setKeyboardHeight(event.endCoordinates.height))
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setKeyboardHeight(0))

    return () => {
      showSub.remove()
      hideSub.remove()
    }
  }, [])

  const onClose = () => {
    ui$.userScriptModalOpen.set(false)
    ui$.editingUserScriptId.set(null)
  }

  const applyImportedScript = (source: string) => {
    const metadata = parseUserscriptMetadata(source)
    const js = stripUserscriptMetadata(source) || source

    setDraft((value) =>
      value
        ? {
            ...value,
            name: value.name || metadata.name,
            hostGlobsText: value.hostGlobsText || metadata.hostGlobs.join(', '),
            // Keep both lists: dropping either could run the script where it was meant to stay out.
            excludeGlobsText: sanitizeExcludeGlobs([
              ...value.excludeGlobsText.split(','),
              ...metadata.excludeGlobs,
            ]).join(', '),
            js,
          }
        : value,
    )
  }

  const onImportScript = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['text/javascript', 'application/javascript', 'text/plain'],
        copyToCacheDirectory: true,
        multiple: false,
      })
      const js = await readPickedScript(result)
      if (!js) {
        return
      }

      applyImportedScript(js)
    } catch (error) {
      console.warn('[UserScriptEditModal] failed to import script', error)
      showToast(t('settings.userStyles.scripts.importFailed'))
    }
  }

  const onRunScript = () => {
    if (!draft?.js.trim()) {
      showToast(t('settings.userStyles.scripts.validation.js'))
      return
    }

    if (!webview) {
      showToast(t('settings.userStyles.noActiveTab'))
      return
    }

    const excludeGlobs = sanitizeExcludeGlobs(draft.excludeGlobsText.split(','))
    if (matchesAnyExcludeGlob(tabs$.currentTab()?.url || '', excludeGlobs)) {
      showToast(t('settings.userStyles.scripts.runExcluded'))
      return
    }

    const script = buildUserScriptExecutionSource({
      name: draft.name || t('settings.userStyles.scripts.namePlaceholder'),
      js: draft.js,
      excludeGlobs,
    })
    void executeWebviewJavaScript(webview, script)
      .then((result) =>
        showToast(
          t(isUserScriptExcludedResult(result) ? 'settings.userStyles.scripts.runExcluded' : 'settings.userStyles.scripts.runComplete'),
        ),
      )
      .catch(() => showToast(t('settings.userStyles.scripts.runFailed')))
  }

  const onDelete = () => {
    if (!draft?.id) {
      return
    }

    const deleteScript = () => {
      userStyles$.deleteCustomScript(draft.id!)
      onClose()
    }

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (window.confirm(t('settings.userStyles.scripts.deleteConfirm'))) {
        deleteScript()
      }
      return
    }

    Alert.alert(t('menus.delete'), t('settings.userStyles.scripts.deleteConfirm'), [
      { text: t('buttons.cancel'), style: 'cancel' },
      {
        text: t('menus.delete'),
        style: 'destructive',
        onPress: deleteScript,
      },
    ])
  }

  const onSave = () => {
    if (!draft) {
      return
    }

    const hostGlobs = sanitizeHostGlobs(draft.hostGlobsText.split(','))
    if (!hostGlobs.length) {
      showToast(t('settings.userStyles.validation.hostGlobs'))
      return
    }

    if (!draft.js.trim()) {
      showToast(t('settings.userStyles.scripts.validation.js'))
      return
    }

    const input = {
      name: draft.name.trim(),
      enabled: draft.enabled,
      hostGlobs,
      excludeGlobs: sanitizeExcludeGlobs(draft.excludeGlobsText.split(',')),
      pinToHeader: draft.pinToHeader,
      js: draft.js,
    }

    if (draft.id) {
      userStyles$.updateCustomScript(draft.id, input)
    } else {
      userStyles$.addCustomScript(input)
    }

    onClose()
  }

  if (!draft) {
    return null
  }

  const content = (
    <View className={inline ? 'pb-4' : 'p-6'} style={inline && keyboardHeight > 0 ? { paddingBottom: keyboardHeight + 16 } : undefined}>
      <View className="flex-row items-center gap-3">
        <View className="h-10 w-10 items-center justify-center rounded-xl bg-indigo-600/10">
          <MaterialIcons name="code" color={tw('#818cf8')} size={20} />
        </View>
        <NouText className="text-xl font-bold tracking-tight">
          {draft.id ? t('settings.userStyles.scripts.editTitle') : t('settings.userStyles.scripts.addTitle')}
        </NouText>
      </View>

      <View className="mt-8">
        <NouText className="mb-2 px-1 text-[11px] font-bold uppercase tracking-[0.2em] text-zinc-500">
          {t('settings.userStyles.nameLabel')}
        </NouText>
        <TextInput
          className={textInputCls}
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={(name) => setDraft((value) => (value ? { ...value, name } : value))}
          placeholder={t('settings.userStyles.scripts.namePlaceholder')}
          placeholderTextColor={tw('#71717a')}
          value={draft.name}
        />
      </View>

      <View className="mt-6">
        <NouText className="mb-2 px-1 text-[11px] font-bold uppercase tracking-[0.2em] text-zinc-500">
          {t('settings.userStyles.hostGlobs.label')}
        </NouText>
        <TextInput
          className={textInputCls}
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={(hostGlobsText) => setDraft((value) => (value ? { ...value, hostGlobsText } : value))}
          placeholder={t('settings.userStyles.hostGlobs.placeholder')}
          placeholderTextColor={tw('#71717a')}
          value={draft.hostGlobsText}
        />
      </View>

      <View className="mt-6">
        <NouText className="mb-2 px-1 text-[11px] font-bold uppercase tracking-[0.2em] text-zinc-500">
          {t('settings.userStyles.excludeGlobs.label')}
        </NouText>
        <TextInput
          className={textInputCls}
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={(excludeGlobsText) => setDraft((value) => (value ? { ...value, excludeGlobsText } : value))}
          placeholder={t('settings.userStyles.excludeGlobs.placeholder')}
          placeholderTextColor={tw('#71717a')}
          value={draft.excludeGlobsText}
        />
        <NouText className="mt-2 px-1 text-xs leading-5 text-zinc-600 dark:text-zinc-400">
          {t('settings.userStyles.excludeGlobs.scriptHint')}
        </NouText>
      </View>

      <View className="mt-6 flex-row items-center justify-between gap-4 rounded-2xl border border-zinc-300 bg-white px-4 py-4 dark:border-zinc-800 dark:bg-zinc-950">
        <View className="flex-1 pr-4">
          <NouText className="font-medium">{t('settings.userStyles.scripts.pinToHeader')}</NouText>
          <NouText className="mt-1 text-xs leading-5 text-zinc-600 dark:text-zinc-400">
            {t('settings.userStyles.scripts.pinToHeaderHint')}
          </NouText>
        </View>
        <Switch
          accessibilityLabel={t('settings.userStyles.scripts.pinToHeader')}
          value={draft.pinToHeader}
          onValueChange={(pinToHeader) => setDraft((value) => (value ? { ...value, pinToHeader } : value))}
          trackColor={{ false: tw('#d4d4d8'), true: tw('#4f46e5') }}
          thumbColor="#ffffff"
          {...Platform.select({
            web: { activeThumbColor: '#ffffff' },
            ios: { style: { transform: [{ scale: 0.7 }] } },
          })}
        />
      </View>

      <View className="mt-6">
        <View className="mb-2 flex-row items-center justify-between gap-3 px-1">
          <NouText className="text-[11px] font-bold uppercase tracking-[0.2em] text-zinc-500">JavaScript</NouText>
          <Pressable onPress={onRunScript} className="h-8 flex-row items-center gap-1.5 rounded-lg bg-indigo-600 px-3 active:bg-indigo-700">
            <MaterialIcons name="play-arrow" color="white" size={16} />
            <NouText className="text-xs font-semibold" style={{ color: 'white' }}>
              {t('settings.userStyles.scripts.run')}
            </NouText>
          </Pressable>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          className="rounded-2xl border border-zinc-300 bg-white dark:border-zinc-800 dark:bg-zinc-950"
        >
          <TextInput
            className="p-4 text-xs text-zinc-900 dark:text-white"
            autoCapitalize="none"
            autoCorrect={false}
            multiline
            onChangeText={(js) => setDraft((value) => (value ? { ...value, js } : value))}
            placeholder={`document.body.dataset.nora = '1'`}
            placeholderTextColor={tw('#71717a')}
            style={{
              height: editorHeight,
              textAlignVertical: 'top',
              fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
              minWidth: inline ? 420 : 800,
            }}
            value={draft.js}
          />
        </ScrollView>
      </View>

      <View className="mt-10 flex-row items-center justify-between gap-4">
        <View className="flex-row items-center gap-2">
          {nIf(
            draft.id,
            <Pressable accessibilityRole="button" accessibilityLabel={t('menus.delete')} onPress={onDelete} className={destructiveActionCls}>
              <MaterialIcons name="delete-outline" color="#ef4444" size={20} />
            </Pressable>,
          )}
        </View>
        <View className="flex-row items-center justify-end gap-2">
          <Pressable onPress={onImportScript} className={secondaryActionCls}>
            <MaterialIcons name="file-upload" color={tw('#71717a')} size={18} />
            <NouText className="text-sm font-semibold text-zinc-700 dark:text-zinc-200">
              {t('settings.userStyles.scripts.import')}
            </NouText>
          </Pressable>
          <NouButton size="1" onPress={onSave} className="h-10 items-center rounded-xl px-4">
            {t('common.save')}
          </NouButton>
        </View>
      </View>
    </View>
  )

  if (inline) {
    return content
  }

  return (
    <BaseCenterModal
      onClose={onClose}
      keyboardAvoidingClassName={keyboardAvoidingClassName}
      containerClassName="lg:w-[50rem] xl:w-[60rem] max-w-[95vw]"
    >
      <ScrollView
        className="max-h-[80vh]"
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: keyboardHeight > 0 ? 16 : 0 }}
      >
        {content}
      </ScrollView>
    </BaseCenterModal>
  )
}
