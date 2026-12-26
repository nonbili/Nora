import { useTabContextMenuItems } from '@/lib/hooks/useTabContextMenuItems'
import React, { memo, useEffect } from 'react'
import { MaterialIcons } from '@/components/icons'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useValue } from '@legendapp/state/react'
import { Pressable, View } from 'react-native'
import { t } from 'i18next'
import { NouContextMenu } from '@/components/menu/NouContextMenu'
import { NouText } from '@/components/NouText'
import { FeedTabIndicator, ServiceIcon } from '@/components/service/Services'
import { clsx } from '@/lib/utils'
import { openUrlInDesktopTab } from '@/lib/desktop-view-actions'
import { useUrlDropTarget } from './useUrlDropTarget'
import { getTabColor } from '@/lib/profile'
import { getSiteFromProfileId } from '@/lib/site-profile'
import { settings$ } from '@/states/settings'
import { tabGroups$ } from '@/states/tab-groups'
import { tabs$, type Tab } from '@/states/tabs'
import { ui$ } from '@/states/ui'
import { TAB_DND_PREFIX } from './DesktopTabsSidebarConstants'

const getTabLabel = (tab?: Pick<Tab, 'title' | 'url'> | null) => tab?.title || tab?.url || t('tabs.new')

export const TabRow = memo<{
  collapsed?: boolean
  groupId: string | null
  index: number
  isActive: boolean
  tab: Tab
}>(({ collapsed = false, groupId, index, isActive, tab }) => {
  const { attributes, listeners, node, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `${TAB_DND_PREFIX}${tab.id}`,
    data: { type: 'tab', tabId: tab.id, groupId, index },
  })
  useEffect(() => {
    if (isActive) {
      node.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }, [isActive, collapsed, node])

  // A URL dropped on a row opens in that tab, the same as dropping it on the tab itself.
  // The list behind the row would open a new tab, so the row keeps the drop to itself.
  const { isUrlOver, dropProps } = useUrlDropTarget((url) => {
    tabGroups$.setActiveGroup(groupId)
    openUrlInDesktopTab(tab.id, url)
  })
  const profileColor = getTabColor(tab)
  const profileName = useValue(() => {
    const site = getSiteFromProfileId(tab.profile)
    if (site) return site
    const profileId = tab.profile || 'default'
    return settings$.profiles.get().find((profile) => profile.id === profileId)?.name || profileId
  })
  const tabLabel = getTabLabel(tab)
  const favicon = (
    <View className="relative">
      <View className={clsx(tab.isPaused && 'opacity-40')}>
        <ServiceIcon url={tab.url} icon={tab.icon} />
      </View>
      {tab.isPaused ? (
        <View className="absolute -bottom-1 -right-1 rounded-full bg-zinc-100 dark:bg-zinc-700">
          <MaterialIcons name="pause-circle-filled" size={10} color="#a1a1aa" />
        </View>
      ) : null}
    </View>
  )
  const row = collapsed ? (
    <div className="group relative">
      <Pressable
        className={clsx(
          'h-9 w-9 items-center justify-center rounded-lg transition-colors',
          isActive
            ? 'bg-white shadow-sm ring-1 ring-zinc-200/80 dark:bg-zinc-700 dark:ring-zinc-500/70'
            : 'hover:bg-zinc-200/70 dark:hover:bg-zinc-800',
        )}
        onPress={() => {
          tabGroups$.setActiveGroup(groupId)
          tabs$.setActiveTabById(tab.id, 'user')
        }}
      >
        {profileColor ? <View style={{ position: 'absolute', left: 0, top: 9, bottom: 9, width: 3, backgroundColor: profileColor }} /> : null}
        {favicon}
      </Pressable>
      <div
        title={t('menus.close')}
        className="absolute -right-1.5 -top-1.5 hidden group-hover:block"
        onPointerDown={(e) => {
          e.stopPropagation()
        }}
      >
        <Pressable
          accessibilityLabel={t('menus.close')}
          className="h-4 w-4 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-zinc-300 transition-colors hover:bg-zinc-100 hover:ring-zinc-400 dark:bg-zinc-700 dark:ring-zinc-600 dark:hover:bg-zinc-600 dark:hover:ring-zinc-500"
          onPress={() => tabs$.closeTab(tabs$.tabs.get().findIndex((currentTab) => currentTab.id === tab.id))}
        >
          <MaterialIcons name="close" size={10} color="#71717a" />
        </Pressable>
      </div>
    </div>
  ) : (
    <Pressable
      className={clsx(
        'min-h-8 flex-row items-center gap-2 rounded-md px-2 py-1 transition-colors',
        isActive
          ? 'bg-white shadow-sm ring-1 ring-zinc-200/80 dark:bg-zinc-700 dark:ring-zinc-500/70'
          : 'hover:bg-zinc-200/70 dark:hover:bg-zinc-800',
      )}
      onPress={() => {
        tabGroups$.setActiveGroup(groupId)
        tabs$.setActiveTabById(tab.id, 'user')
      }}
    >
      <View className="h-4 w-1 shrink-0 rounded-full" style={{ backgroundColor: profileColor }} />
      <View className="h-4 w-4 shrink-0 items-center justify-center">{favicon}</View>
      <View className="min-w-0 flex-1">
        <NouText
          className={clsx(
            'text-xs font-medium',
            isActive ? 'text-zinc-900 dark:text-zinc-50' : 'text-zinc-800 dark:text-zinc-200',
            tab.isPaused && 'italic opacity-60',
          )}
          numberOfLines={1}
        >
          {getTabLabel(tab)}
        </NouText>
      </View>
      <FeedTabIndicator url={tab.url} />
      <div title={t('menus.close')}>
        <Pressable
          accessibilityLabel={t('menus.close')}
          className="h-5 w-5 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-zinc-300/70 dark:hover:bg-zinc-600"
          onPress={() => tabs$.closeTab(tabs$.tabs.get().findIndex((currentTab) => currentTab.id === tab.id))}
        >
          <MaterialIcons name="close" size={14} color="#71717a" />
        </Pressable>
      </div>
    </Pressable>
  )

  const runWebviewAction = (action: (webview: any) => void) => {
    const performIfActive = () => {
      const webview = ui$.webview.get()
      if (webview) action(webview)
    }
    const activeIndex = tabs$.activeTabIndex.get()
    const activeId = tabs$.tabs.get()[activeIndex]?.id
    if (activeId === tab.id) {
      performIfActive()
      return
    }
    tabs$.setActiveTabById(tab.id, 'user')
    setTimeout(performIfActive, 80)
  }
  const items = useTabContextMenuItems(tab, { runWebviewAction })
  const titleAttr = [
    collapsed && tabLabel,
    tab.url,
    t('profiles.currentProfile', { name: profileName }),
  ].filter(Boolean).join('\n')

  return (
    <div
      ref={setNodeRef}
      title={titleAttr}
      className={clsx('rounded-md', isUrlOver && 'ring-2 ring-indigo-400/70')}
      style={{
        // Leave room for the sticky new-tab button when revealing this row.
        scrollMarginBottom: collapsed ? 40 : 36,
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0 : 1,
      }}
      {...dropProps}
      {...attributes}
      {...listeners}
    >
      <NouContextMenu items={items}>{row}</NouContextMenu>
    </div>
  )
})
TabRow.displayName = 'TabRow'

export const TabRowPreview: React.FC<{ tab: Tab; collapsed?: boolean }> = ({ tab, collapsed = false }) => {
  const profileColor = getTabColor(tab)
  if (collapsed) {
    return (
      <div
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: 36,
          width: 36,
          borderRadius: 8,
          background: '#ffffff',
          boxShadow: '0 10px 20px rgba(0,0,0,0.18)',
          cursor: 'grabbing',
          zIndex: 9999,
        }}
      >
        {profileColor ? <span style={{ position: 'absolute', left: 0, top: 9, bottom: 9, width: 3, backgroundColor: profileColor }} /> : null}
        <ServiceIcon url={tab.url} icon={tab.icon} />
      </div>
    )
  }
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        minHeight: 32,
        padding: '4px 8px',
        borderRadius: 6,
        background: '#ffffff',
        boxShadow: '0 10px 20px rgba(0,0,0,0.18)',
        cursor: 'grabbing',
        zIndex: 9999,
      }}
    >
      <span style={{ width: 4, height: 20, borderRadius: 999, backgroundColor: profileColor, flexShrink: 0 }} />
      <span style={{ width: 16, height: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <ServiceIcon url={tab.url} icon={tab.icon} />
      </span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          fontSize: 12,
          fontWeight: 500,
          color: '#18181b',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {getTabLabel(tab)}
      </span>
      <FeedTabIndicator url={tab.url} />
    </div>
  )
}
