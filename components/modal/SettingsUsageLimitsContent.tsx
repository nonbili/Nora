import { useMemo, useState } from 'react'
import { Alert, Pressable, ScrollView, TextInput, View } from 'react-native'
import { useValue } from '@legendapp/state/react'
import { t } from 'i18next'
import { MaterialIcons } from '@/components/icons'
import { NouText } from '../NouText'
import { NouButton } from '../button/NouButton'
import { NouSwitch } from '../switch/NouSwitch'
import { NouMenu } from '../menu/NouMenu'
import { MaterialButton } from '../button/IconButtons'
import { isIos, isWeb } from '@/lib/utils'
import { BaseCenterModal } from './BaseCenterModal'
import { settingsUi, SettingsSurface } from './SettingsPrimitives'
import {
  usageLimits$,
  type UsageLimit,
  type UsageLimitScope,
  getLimitUsageToday,
} from '@/states/usage-limits'
import { formatMinutes } from '@/lib/usage-limits'
import { services } from '../service/Services'
import { showToast } from '@/lib/toast'
import { useTwColor } from '@/lib/theme'

const subheaderCls = settingsUi.subheaderCls
const surfaceCls = settingsUi.surfaceCls
const rowCls = settingsUi.rowCls
const rowBorderCls = settingsUi.rowBorderCls
const iconWrapCls = settingsUi.iconWrapCls
const textInputCls = settingsUi.textInputCls

type LimitDraft = {
  id: string | null
  name: string
  applyAll: boolean
  selectedServices: Record<string, boolean>
  hours: string
  minutes: string
}

const emptyDraft = (): LimitDraft => ({
  id: null,
  name: '',
  applyAll: false,
  selectedServices: {},
  hours: '1',
  minutes: '0',
})

const draftFromLimit = (limit: UsageLimit): LimitDraft => {
  const dailyMinutes = limit.dailyMinutes
  const hours = Math.floor(dailyMinutes / 60)
  const minutes = dailyMinutes % 60
  return {
    id: limit.id,
    name: limit.name,
    applyAll: limit.scope.kind === 'all',
    selectedServices:
      limit.scope.kind === 'services'
        ? Object.fromEntries(limit.scope.services.map((s) => [s, true]))
        : {},
    hours: String(hours),
    minutes: String(minutes),
  }
}

const getLimitState = (used: number, dailyMinutes: number) => {
  if (used >= dailyMinutes) return 'locked'
  if (used / Math.max(1, dailyMinutes) >= 0.8) return 'near'
  return 'ok'
}

const PinSection: React.FC = () => {
  const tw = useTwColor()
  const pin = useValue(usageLimits$.pin)
  const [open, setOpen] = useState<null | 'set' | 'change' | 'remove'>(null)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)

  const close = () => {
    setOpen(null)
    setCurrent('')
    setNext('')
    setConfirm('')
    setError(null)
  }

  const submit = () => {
    if (open === 'set') {
      if (!next) {
        setError(t('usageLimits.pin.errorEmpty'))
        return
      }
      if (next !== confirm) {
        setError(t('usageLimits.pin.errorMismatch'))
        return
      }
      usageLimits$.setPin(next)
      close()
      return
    }
    if (current !== pin) {
      setError(t('usageLimits.pin.errorIncorrect'))
      return
    }
    if (open === 'remove') {
      usageLimits$.setPin(null)
      close()
      return
    }
    if (open === 'change') {
      if (!next) {
        setError(t('usageLimits.pin.errorEmpty'))
        return
      }
      if (next !== confirm) {
        setError(t('usageLimits.pin.errorMismatch'))
        return
      }
      usageLimits$.setPin(next)
      close()
    }
  }

  return (
    <>
      <View>
        <NouText className={subheaderCls}>{t('usageLimits.pin.label')}</NouText>
        <SettingsSurface className={pin ? 'border-emerald-300 dark:border-emerald-900/80' : ''}>
          <View className="px-4 py-4">
            <View className="flex-row items-start justify-between gap-3">
              <View className="flex-row flex-1 items-start gap-3">
                <View
                  className={[
                    iconWrapCls,
                    pin
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900'
                      : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900',
                  ].join(' ')}
                >
                  <MaterialIcons name={pin ? 'lock' : 'lock-open'} size={20} color={pin ? '#059669' : '#d97706'} />
                </View>
                <View className="flex-1">
                  <View className="flex-row flex-wrap items-center gap-2">
                    <NouText className="font-semibold">
                      {pin ? t('usageLimits.pin.set') : t('usageLimits.pin.notSet')}
                    </NouText>
                  </View>
                  <NouText className="mt-1 text-sm leading-5 text-zinc-600 dark:text-zinc-400">
                    {t('usageLimits.pin.hint')}
                  </NouText>
                </View>
              </View>
              {pin ? (
                <NouMenu
                  trigger={isWeb ? <MaterialButton name="more-vert" /> : isIos ? 'ellipsis' : 'filled.MoreVert'}
                  items={[
                    { label: t('usageLimits.pin.change'), handler: () => setOpen('change') },
                    { label: t('usageLimits.pin.remove'), handler: () => setOpen('remove') },
                  ]}
                />
              ) : (
                <NouButton size="1" onPress={() => setOpen('set')}>
                  {t('usageLimits.pin.setAction')}
                </NouButton>
              )}
            </View>
          </View>
        </SettingsSurface>
      </View>

      {open ? (
        <BaseCenterModal onClose={close} containerClassName="max-h-[80vh] overflow-hidden">
          <ScrollView keyboardShouldPersistTaps="handled">
            <View className="p-5 gap-3">
              <NouText className="text-lg font-semibold">
                {open === 'set'
                  ? t('usageLimits.pin.setAction')
                  : open === 'change'
                  ? t('usageLimits.pin.change')
                  : t('usageLimits.pin.remove')}
              </NouText>
              {open !== 'set' ? (
                <TextInput
                  className={textInputCls}
                  placeholder={t('usageLimits.pin.currentPlaceholder')}
                  placeholderTextColor={tw('#71717a')}
                  autoCapitalize="none"
                  autoCorrect={false}
                  secureTextEntry
                  value={current}
                  onChangeText={(v) => {
                    setCurrent(v)
                    setError(null)
                  }}
                />
              ) : null}
              {open !== 'remove' ? (
                <>
                  <TextInput
                    className={textInputCls}
                    placeholder={t('usageLimits.pin.newPlaceholder')}
                    placeholderTextColor={tw('#71717a')}
                    autoCapitalize="none"
                    autoCorrect={false}
                    secureTextEntry
                    value={next}
                    onChangeText={(v) => {
                      setNext(v)
                      setError(null)
                    }}
                  />
                  <TextInput
                    className={textInputCls}
                    placeholder={t('usageLimits.pin.confirmPlaceholder')}
                    placeholderTextColor={tw('#71717a')}
                    autoCapitalize="none"
                    autoCorrect={false}
                    secureTextEntry
                    value={confirm}
                    onChangeText={(v) => {
                      setConfirm(v)
                      setError(null)
                    }}
                  />
                </>
              ) : null}
              {error ? (
                <NouText className="text-sm text-red-600 dark:text-red-400">{error}</NouText>
              ) : null}
              <View className="mt-2 flex-row justify-end gap-2">
                <NouButton variant="outline" size="1" onPress={close}>
                  {t('buttons.cancel')}
                </NouButton>
                <NouButton size="1" onPress={submit}>
                  {t('buttons.save')}
                </NouButton>
              </View>
            </View>
          </ScrollView>
        </BaseCenterModal>
      ) : null}
    </>
  )
}

const LimitEditor: React.FC<{
  draft: LimitDraft
  onChange: (next: LimitDraft) => void
  onClose: () => void
  onSubmit: () => void
}> = ({ draft, onChange, onClose, onSubmit }) => {
  const tw = useTwColor()
  const serviceEntries = useMemo(() => Object.entries(services), [])
  return (
    <BaseCenterModal onClose={onClose} containerClassName="max-h-[80vh] overflow-hidden">
      <ScrollView keyboardShouldPersistTaps="handled">
        <View className="p-5 gap-4">
          <NouText className="text-lg font-semibold">
            {draft.id ? t('usageLimits.editor.editTitle') : t('usageLimits.editor.addTitle')}
          </NouText>

          <View>
            <NouText className="mb-2 px-1 text-[11px] font-bold uppercase tracking-[0.2em] text-zinc-500">
              {t('usageLimits.editor.name')}
            </NouText>
            <TextInput
              className={textInputCls}
              value={draft.name}
              onChangeText={(name) => onChange({ ...draft, name })}
              placeholder={t('usageLimits.editor.namePlaceholder')}
              placeholderTextColor={tw('#71717a')}
            />
          </View>

          <View>
            <NouText className="mb-2 px-1 text-[11px] font-bold uppercase tracking-[0.2em] text-zinc-500">
              {t('usageLimits.editor.dailyLimit')}
            </NouText>
            <View className="flex-row gap-2">
              <View className="flex-1">
                <TextInput
                  className={textInputCls}
                  value={draft.hours}
                  keyboardType="number-pad"
                  onChangeText={(hours) => onChange({ ...draft, hours: hours.replace(/[^0-9]/g, '') })}
                  placeholder={t('usageLimits.editor.hours')}
                  placeholderTextColor={tw('#71717a')}
                />
                <NouText className="mt-1 text-xs text-zinc-500">{t('usageLimits.editor.hours')}</NouText>
              </View>
              <View className="flex-1">
                <TextInput
                  className={textInputCls}
                  value={draft.minutes}
                  keyboardType="number-pad"
                  onChangeText={(minutes) => onChange({ ...draft, minutes: minutes.replace(/[^0-9]/g, '') })}
                  placeholder={t('usageLimits.editor.minutes')}
                  placeholderTextColor={tw('#71717a')}
                />
                <NouText className="mt-1 text-xs text-zinc-500">{t('usageLimits.editor.minutes')}</NouText>
              </View>
            </View>
          </View>

          <View>
            <NouText className="mb-2 px-1 text-[11px] font-bold uppercase tracking-[0.2em] text-zinc-500">
              {t('usageLimits.editor.scope')}
            </NouText>
            <View className={surfaceCls}>
              <View className={rowCls}>
                <NouSwitch
                  label={<NouText>{t('usageLimits.scope.all')}</NouText>}
                  value={draft.applyAll}
                  onPress={() => onChange({ ...draft, applyAll: !draft.applyAll })}
                />
              </View>
              {!draft.applyAll
                ? serviceEntries.map(([id, [name, icon]], index) => (
                    <View
                      key={id}
                      className={[rowCls, rowBorderCls, index === 0 ? 'border-t-2 border-zinc-100 dark:border-zinc-950' : ''].join(' ')}
                    >
                      <NouSwitch
                        label={
                          <View className="flex-row items-center gap-2">
                            {icon()}
                            <NouText>{name}</NouText>
                          </View>
                        }
                        value={!!draft.selectedServices[id]}
                        onPress={() =>
                          onChange({
                            ...draft,
                            selectedServices: {
                              ...draft.selectedServices,
                              [id]: !draft.selectedServices[id],
                            },
                          })
                        }
                      />
                    </View>
                  ))
                : null}
            </View>
          </View>

          <View className="mt-2 flex-row justify-end gap-2">
            <NouButton variant="outline" size="1" onPress={onClose}>
              {t('buttons.cancel')}
            </NouButton>
            <NouButton size="1" onPress={onSubmit}>
              {draft.id ? t('buttons.save') : t('usageLimits.editor.add')}
            </NouButton>
          </View>
        </View>
      </ScrollView>
    </BaseCenterModal>
  )
}

const PIN_GRACE_MS = 30 * 60 * 1000
let pinUnlockedUntil = 0
const isPinUnlocked = () => Date.now() < pinUnlockedUntil
const refreshPinUnlock = () => {
  pinUnlockedUntil = Date.now() + PIN_GRACE_MS
}

const PinPrompt: React.FC<{ onClose: () => void; onConfirm: () => void; title: string }> = ({
  onClose,
  onConfirm,
  title,
}) => {
  const tw = useTwColor()
  const pin = useValue(usageLimits$.pin)
  const [entered, setEntered] = useState('')
  const [error, setError] = useState(false)
  return (
    <BaseCenterModal onClose={onClose} containerClassName="overflow-hidden">
      <View className="p-5 gap-3">
        <NouText className="text-lg font-semibold">{title}</NouText>
        <TextInput
          className={textInputCls}
          placeholder={t('usageLimits.pin.currentPlaceholder')}
          placeholderTextColor={tw('#71717a')}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          value={entered}
          onChangeText={(v) => {
            setEntered(v)
            setError(false)
          }}
        />
        {error ? (
          <NouText className="text-sm text-red-600 dark:text-red-400">
            {t('usageLimits.pin.errorIncorrect')}
          </NouText>
        ) : null}
        <View className="flex-row justify-end gap-2">
          <NouButton variant="outline" size="1" onPress={onClose}>
            {t('buttons.cancel')}
          </NouButton>
          <NouButton
            size="1"
            onPress={() => {
              if (entered === pin) {
                refreshPinUnlock()
                onConfirm()
              } else setError(true)
            }}
          >
            {t('buttons.confirm')}
          </NouButton>
        </View>
      </View>
    </BaseCenterModal>
  )
}

const ScopeBadges: React.FC<{ scope: UsageLimitScope }> = ({ scope }) => {
  if (scope.kind === 'all') {
    return (
      <View className="mt-2 flex-row flex-wrap gap-1.5">
        <View className="rounded-full bg-indigo-100 dark:bg-indigo-500/15 px-2.5 py-1">
          <NouText className="text-xs text-indigo-700 dark:text-indigo-300">
            {t('usageLimits.scope.all')}
          </NouText>
        </View>
      </View>
    )
  }
  if (!scope.services.length) {
    return (
      <NouText className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
        {t('usageLimits.scope.none')}
      </NouText>
    )
  }
  return (
    <View className="mt-2 flex-row flex-wrap gap-1.5">
      {scope.services.map((id) => {
        const name = services[id]?.[0] || id
        return (
          <View key={id} className="rounded-full bg-zinc-200 dark:bg-zinc-800 px-2.5 py-1">
            <NouText className="text-xs text-zinc-700 dark:text-zinc-200">{name}</NouText>
          </View>
        )
      })}
    </View>
  )
}

export const SettingsUsageLimitsContent: React.FC = () => {
  const tw = useTwColor()
  const limits = useValue(usageLimits$.limits)
  const pin = useValue(usageLimits$.pin)
  const usageMap = useValue(usageLimits$.usage)
  void usageMap

  const [editorDraft, setEditorDraft] = useState<LimitDraft | null>(null)
  const [pendingDelete, setPendingDelete] = useState<string | null>(null)
  const [pendingEditId, setPendingEditId] = useState<string | null>(null)

  const openAdd = () => {
    if (!pin) {
      showToast(t('usageLimits.pin.requiredFirst'))
      return
    }
    setEditorDraft(emptyDraft())
  }

  const openEdit = (limit: UsageLimit) => {
    if (isPinUnlocked()) {
      setEditorDraft(draftFromLimit(limit))
      return
    }
    setPendingEditId(limit.id)
  }

  const requestDelete = (id: string) => {
    if (!pin) {
      showToast(t('usageLimits.pin.requiredFirst'))
      return
    }
    if (isPinUnlocked()) {
      Alert.alert(t('menus.delete'), t('usageLimits.deleteConfirm'), [
        { text: t('buttons.cancel'), style: 'cancel' },
        { text: t('menus.delete'), style: 'destructive', onPress: () => usageLimits$.deleteLimit(id) },
      ])
      return
    }
    setPendingDelete(id)
  }

  const submitDraft = () => {
    if (!editorDraft) return
    const draft = editorDraft
    const name = draft.name.trim() || t('usageLimits.editor.defaultName')
    const hours = parseInt(draft.hours || '0', 10) || 0
    const minutes = parseInt(draft.minutes || '0', 10) || 0
    const total = hours * 60 + minutes
    if (total < 1) {
      showToast(t('usageLimits.editor.errorMinutes'))
      return
    }
    let scope: UsageLimitScope
    if (draft.applyAll) {
      scope = { kind: 'all' }
    } else {
      const selected = Object.entries(draft.selectedServices)
        .filter(([, on]) => on)
        .map(([id]) => id)
      if (!selected.length) {
        showToast(t('usageLimits.editor.errorScope'))
        return
      }
      scope = { kind: 'services', services: selected }
    }
    if (draft.id) {
      usageLimits$.updateLimit(draft.id, { name, scope, dailyMinutes: total })
    } else {
      usageLimits$.addLimit(name, scope, total)
    }
    setEditorDraft(null)
  }

  return (
    <View className="pb-4 gap-8">
      <PinSection />

      <View>
        <View className="mb-3 flex-row items-center justify-between gap-3">
          <NouText className="text-xs uppercase tracking-[0.18em] text-zinc-600 dark:text-gray-500">
            {t('usageLimits.limits')}
          </NouText>
          <Pressable
            onPress={openAdd}
            accessibilityRole="button"
            accessibilityLabel={t('usageLimits.editor.addTitle')}
            className="h-8 w-8 items-center justify-center rounded-full border border-zinc-300 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 active:bg-zinc-200 dark:active:bg-zinc-800"
          >
            <MaterialIcons name="add" size={18} color={tw('#6366f1')} />
          </Pressable>
        </View>
        <SettingsSurface>
          {!limits.length ? (
            <View className="items-center px-5 py-8">
              <View className="mb-3 h-12 w-12 items-center justify-center rounded-2xl bg-zinc-200 dark:bg-zinc-800">
                <MaterialIcons name="timer" size={24} color={tw('#71717a')} />
              </View>
              <NouText className="font-semibold">{t('usageLimits.empty')}</NouText>
              <NouText className="mt-1 text-center text-sm leading-5 text-zinc-600 dark:text-zinc-400">
                {t('usageLimits.emptyHint')}
              </NouText>
              <NouButton className="mt-4" size="1" onPress={openAdd}>
                {t('usageLimits.editor.add')}
              </NouButton>
            </View>
          ) : null}
          {limits.map((limit, index) => {
            if (!limit) return null
            const used = getLimitUsageToday(limit.id)
            const ratio = Math.max(0, Math.min(1, used / Math.max(1, limit.dailyMinutes)))
            const state = getLimitState(used, limit.dailyMinutes)
            const isOver = state === 'locked'
            const isNear = state === 'near'
            return (
              <View
                key={limit.id}
                className={['px-4 py-4', index !== limits.length - 1 && rowBorderCls].filter(Boolean).join(' ')}
              >
                <View className="flex-row items-start justify-between gap-3">
                  <View className="flex-row flex-1 items-start gap-3">
                    <View
                      className={[
                        'h-10 w-10 items-center justify-center rounded-2xl border',
                        isOver
                          ? 'border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/30'
                          : isNear
                          ? 'border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30'
                          : 'border-transparent bg-zinc-100 dark:bg-zinc-950',
                      ].join(' ')}
                    >
                      <MaterialIcons
                        name={isOver ? 'lock' : isNear ? 'timelapse' : 'timer'}
                        size={19}
                        color={isOver ? '#dc2626' : isNear ? '#d97706' : tw('#6366f1')}
                      />
                    </View>
                    <View className="flex-1">
                      <View className="flex-row flex-wrap items-center gap-2">
                        <NouText className="font-semibold">{limit.name}</NouText>
                      </View>
                      <NouText className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                        {t('usageLimits.usageLine', {
                          used: formatMinutes(used),
                          limit: formatMinutes(limit.dailyMinutes),
                        })}
                      </NouText>
                      <ScopeBadges scope={limit.scope} />
                    </View>
                  </View>
                  <NouMenu
                    trigger={isWeb ? <MaterialButton name="more-vert" /> : isIos ? 'ellipsis' : 'filled.MoreVert'}
                    items={[
                      { label: t('common.edit'), handler: () => openEdit(limit) },
                      { label: t('menus.delete'), handler: () => requestDelete(limit.id) },
                    ]}
                  />
                </View>

                <View className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                  <View
                    className={isOver ? 'h-full bg-red-500' : isNear ? 'h-full bg-amber-500' : 'h-full bg-indigo-500'}
                    style={{ width: `${ratio * 100}%` }}
                  />
                </View>
              </View>
            )
          })}
        </SettingsSurface>
      </View>

      {editorDraft ? (
        <LimitEditor
          draft={editorDraft}
          onChange={setEditorDraft}
          onClose={() => setEditorDraft(null)}
          onSubmit={submitDraft}
        />
      ) : null}

      {pendingEditId ? (
        <PinPrompt
          title={t('usageLimits.pin.confirmEdit')}
          onClose={() => setPendingEditId(null)}
          onConfirm={() => {
            const limit = usageLimits$.limits.get().find((l) => l?.id === pendingEditId)
            setPendingEditId(null)
            if (limit) setEditorDraft(draftFromLimit(limit))
          }}
        />
      ) : null}

      {pendingDelete ? (
        <PinPrompt
          title={t('usageLimits.pin.confirmDelete')}
          onClose={() => setPendingDelete(null)}
          onConfirm={() => {
            const id = pendingDelete
            setPendingDelete(null)
            Alert.alert(t('menus.delete'), t('usageLimits.deleteConfirm'), [
              { text: t('buttons.cancel'), style: 'cancel' },
              {
                text: t('menus.delete'),
                style: 'destructive',
                onPress: () => usageLimits$.deleteLimit(id),
              },
            ])
          }}
        />
      ) : null}
    </View>
  )
}
