import { tr } from '../../utils/tr.ts'
import { useEffect, useState } from 'react'
import { Box } from '@mui/material'
import PanelIconButton from '../common/PanelIconButton'
import { DeleteOutline, MoreHoriz, OpenInNew } from '../common/AppIcons'
import AppContextMenu from '../common/AppContextMenu'
import { openWidgetInstance } from '../../store/useWidgetStore'
import { useHomeStore, widgetCardId } from '../../store/useHomeStore'
import { instanceLabel, pinToDesktop } from '../../utils/widgets/widgetActions'
import WidgetHost from './WidgetHost'
import { WidgetGlyph } from './widgetIcons'
import { HomeCardHeader, homeCardSx } from '../settings/homeCards'

interface HomeWidgetCardProps {
  instanceId: any
  editing?: boolean
}

/** 首页上的组件卡片：引用一个组件实例，以紧凑尺寸显示 */
export default function HomeWidgetCard({ instanceId, editing }: HomeWidgetCardProps) {
  const [info, setInfo] = useState(null)
  const [menu, setMenu] = useState(null)
  useEffect(() => {
    const load = () => window.electronAPI.widgets.getInstance(instanceId).then((result) => setInfo(result?.success ? result.data : { missing: true }))
    load()
    return window.electronAPI.widgets.onListChanged?.(load)
  }, [instanceId])
  // 实例已被彻底删除：自动从首页移除
  useEffect(() => {
    if (info?.missing) useHomeStore.getState().removeCard(widgetCardId(instanceId))
  }, [info, instanceId])
  if (!info || info.missing) return null

  return (
    <Box sx={homeCardSx(false)}>
      {/* 与首页其他卡片的标题一致；点标题打开组件主页 */}
      <Box onClick={() => openWidgetInstance(instanceId)} sx={{ cursor: 'pointer', borderRadius: '8px', '&:hover .home-widget-title': { color: 'text.primary' } }}>
        <HomeCardHeader
          icon={(props) => <WidgetGlyph icon={info.widget.manifest?.icon} {...props} />}
          title={<Box component="span" className="home-widget-title" sx={{ transition: 'color 150ms ease' }}>{instanceLabel(info.widget.name, info.instance.name)}</Box>}
          action={!editing && (
            <PanelIconButton title={tr('更多')} size="sm" onClick={(event) => { event.stopPropagation(); setMenu({ el: event.currentTarget }) }}>
              <MoreHoriz />
            </PanelIconButton>
          )}
        />
      </Box>
      {/* 组件自带内边距，抵消一部分，让内容与卡片标题对齐 */}
      <Box sx={{ mx: -1.5, mb: -1 }}>
        <WidgetHost instanceId={instanceId} size="compact" surface="dashboard" minHeight={48} maxHeight={320} />
      </Box>
      <AppContextMenu anchor={menu} onClose={() => setMenu(null)} items={[
        { label: tr('固定到桌面'), icon: <OpenInNew fontSize="small" />, onClick: () => pinToDesktop(instanceId, { size: 'compact' }) },
        { divider: true },
        { label: tr('从首页移除'), icon: <DeleteOutline fontSize="small" />, danger: true, onClick: () => useHomeStore.getState().removeCard(widgetCardId(instanceId)) },
      ]} />
    </Box>
  )
}
