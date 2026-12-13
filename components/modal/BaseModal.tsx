import { clsx, isAndroid, isIos, isWeb } from '@/lib/utils'
import { ReactNode } from 'react'
import { KeyboardAvoidingView, Modal, Pressable, View, useWindowDimensions } from 'react-native'
import { SafeAreaView, useSafeAreaInsets, type Edge } from 'react-native-safe-area-context'
import { AndroidSheet, type AndroidSheetOptions } from './AndroidSheet'

export const SHEET_MAX_WIDTH = 768

export const BaseModal: React.FC<{
  className?: string
  children: ReactNode
  onClose: () => void
  onRequestClose?: () => void
  useNativeModal?: boolean
  safeAreaEdges?: Edge[]
  sheetOnPhone?: boolean
  androidSheet?: AndroidSheetOptions
  onShow?: () => void
}> = ({
  className,
  children,
  onClose,
  onRequestClose,
  useNativeModal = !isWeb,
  safeAreaEdges,
  sheetOnPhone = false,
  androidSheet,
  onShow,
}) => {
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const inner = isWeb ? children : <SafeAreaView className="flex-1 max-h-full" edges={safeAreaEdges}>{children}</SafeAreaView>

  if (isAndroid && sheetOnPhone && width < SHEET_MAX_WIDTH) {
    return (
      <AndroidSheet {...androidSheet} onShow={onShow} onClose={onRequestClose || onClose}>
        {children}
      </AndroidSheet>
    )
  }

  if (isIos && sheetOnPhone && width < SHEET_MAX_WIDTH) {
    return (
      <Modal visible animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal onShow={onShow} onRequestClose={onRequestClose || onClose}>
        <SafeAreaView className="flex-1 bg-zinc-100 dark:bg-gray-950" edges={['bottom', 'left', 'right']}>
          {children}
        </SafeAreaView>
      </Modal>
    )
  }

  if (!isWeb && useNativeModal) {
    return (
      <Modal transparent visible onShow={onShow} onRequestClose={onRequestClose || onClose}>
        <View className="flex-1">
          <Pressable className="absolute inset-0 bg-zinc-300/50 dark:bg-gray-600/50" onPress={onClose} />
          <KeyboardAvoidingView
            behavior={isIos ? 'padding' : undefined}
            className="bg-zinc-100 dark:bg-gray-950 absolute top-0 left-0 bottom-0 w-[30rem] max-w-[80vw] flex-1"
            style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}
          >
            {inner}
          </KeyboardAvoidingView>
        </View>
      </Modal>
    )
  }

  return (
    <View className={clsx('absolute inset-0 z-10', className)}>
      <Pressable className="absolute inset-0 bg-zinc-300/50 dark:bg-gray-600/50" onPress={onClose} />
      <KeyboardAvoidingView
        behavior={isIos ? 'padding' : undefined}
        className="bg-zinc-100 dark:bg-gray-950 absolute top-0 left-0 bottom-0 w-[30rem] max-w-[80vw] flex-1"
        style={!isWeb ? { paddingTop: insets.top, paddingBottom: insets.bottom } : undefined}
      >
        {inner}
      </KeyboardAvoidingView>
    </View>
  )
}
