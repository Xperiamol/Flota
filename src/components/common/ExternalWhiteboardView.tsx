import { useMemo } from 'react'
import type { ComponentProps, MutableRefObject } from 'react'
import { Excalidraw, THEME } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import { canvasBackground } from '../../utils/whiteboardSurfaceTheme'

interface ExternalWhiteboardViewProps {
  whiteboard?: { elements?: any[]; appState?: { viewBackgroundColor?: string }; files?: Record<string, any> }
  isDark?: boolean
  editable?: boolean
  onChange?: ComponentProps<typeof Excalidraw>['onChange']
  apiRef?: MutableRefObject<any>
}

// 外部 .excalidraw 文件：默认只读查看（可平移缩放），editable 时可直接编辑
const ExternalWhiteboardView = ({ whiteboard, isDark, editable = false, onChange, apiRef }: ExternalWhiteboardViewProps) => {
  const initialData = useMemo(() => ({
    elements: whiteboard?.elements || [],
    appState: {
      viewBackgroundColor: canvasBackground(whiteboard?.appState?.viewBackgroundColor)
    },
    files: whiteboard?.files || {},
    scrollToContent: true
  }), [whiteboard])

  return (
    <Excalidraw
      initialData={initialData}
      excalidrawAPI={(api) => { if (apiRef) apiRef.current = api }}
      onChange={onChange}
      viewModeEnabled={!editable}
      zenModeEnabled={!editable}
      theme={isDark ? THEME.DARK : THEME.LIGHT}
      UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false, clearCanvas: false, changeViewBackgroundColor: editable, toggleTheme: false } }}
    />
  )
}

export default ExternalWhiteboardView
