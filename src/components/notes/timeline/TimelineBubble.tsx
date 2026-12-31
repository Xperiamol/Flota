import { tr } from '../../../utils/tr.ts'
import { memo } from 'react'
import { Box, Chip, IconButton, Stack, Typography, alpha, useTheme } from '@mui/material'
import { AddTask, AttachFile, Brush, CheckCircle, Notes, RadioButtonUnchecked } from '../../common/AppIcons'
import { glassSx } from '../../../styles/materials'
import AssistantBubble, { timelineCardWidth } from './AssistantBubble'
import TimelineAudioPlayers from './TimelineAudioPlayers'

const IMAGE_LIMIT = 4
const AUDIO_LIMIT = 2
const FILE_LIMIT = 2

/** 时间轴里自己记下的一条（笔记、画布或待办）。回调的引用必须稳定，否则 memo 不起作用 */
type BubbleHandler = (...args: any[]) => any

interface TimelineBubbleProps {
  /** 时间轴条目：笔记、待办等的归一化结构 */
  item: any
  clock?: string
  selected?: boolean
  previewFailed?: boolean
  displayImageSrc: (src: any) => any
  resolvedAudios: any
  assistantItems?: any[]
  assistant: any
  onShowDetail?: BubbleHandler
  onOpen?: BubbleHandler
  onContextMenu?: BubbleHandler
  onToggleTodo?: BubbleHandler
  onOpenLink?: BubbleHandler
  onPreviewImage?: BubbleHandler
  onPreviewError?: BubbleHandler
}

function TimelineBubble({
  item, clock, selected, previewFailed, displayImageSrc, resolvedAudios, assistantItems, assistant,
  onShowDetail, onOpen, onContextMenu, onToggleTodo, onOpenLink, onPreviewImage, onPreviewError,
}: TimelineBubbleProps) {
  const theme = useTheme()
  const isTodo = item.type === 'todo'
  const showWhiteboardPreview = item.noteKind === 'whiteboard' && item.whiteboardPreviewUrl && !previewFailed
  const timelineAudios = item.audios?.slice(0, AUDIO_LIMIT) || []
  const timelineFiles = item.files?.slice(0, FILE_LIMIT) || []
  const timelineImages = item.images?.slice(0, IMAGE_LIMIT) || []
  const hiddenAudioCount = Math.max((item.audios?.length || 0) - timelineAudios.length, 0)
  const hiddenFileCount = Math.max((item.files?.length || 0) - timelineFiles.length, 0)
  const hiddenImageCount = Math.max((item.images?.length || 0) - timelineImages.length, 0)

  return (
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'flex-end',
        mb: 1.25
      }}
    >
      <Box
        data-timeline-bubble=""
        onClick={(event) => onShowDetail(event, item)}
        onDoubleClick={() => onOpen(item)}
        onContextMenu={(event) => onContextMenu(event, item)}
        sx={{
          maxWidth: timelineCardWidth,
          display: 'flex',
          flexDirection: 'row-reverse',
          alignItems: 'flex-end',
          gap: 1
        }}
      >
        <Box
          sx={{
            px: 1.5,
            py: 1.1,
            minWidth: 0,
            borderRadius: '16px',
            color: 'text.primary',
            ...glassSx(theme, 'card'),
            ...(selected ? {
              borderColor: alpha(theme.palette.primary.main, 0.45),
              boxShadow: `0 0 0 3px ${alpha(theme.palette.primary.main, 0.12)}`
            } : {}),
            transition: 'border-color 150ms ease, box-shadow 150ms ease',
            cursor: 'pointer'
          }}
        >
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: item.title && (item.body || item.audios?.length) ? 0.35 : 0, display: (isTodo || item.title) ? 'flex' : 'none' }}>
            {isTodo && (
              <IconButton
                size="small"
                onClick={(event) => {
                  event.stopPropagation()
                  onToggleTodo(item)
                }}
                sx={{ p: 0.2, color: item.done ? 'success.main' : 'text.secondary' }}
              >
                {item.done ? <CheckCircle fontSize="small" /> : <RadioButtonUnchecked fontSize="small" />}
              </IconButton>
            )}
            {item.title && (
              <Typography
                sx={{
                  fontSize: 14,
                  fontWeight: 650,
                  lineHeight: 1.5,
                  textDecoration: item.done ? 'line-through' : 'none',
                  opacity: item.done ? 0.62 : 1,
                  minWidth: 0,
                  overflowWrap: 'anywhere',
                  wordBreak: 'break-word'
                }}
              >
                {item.title}
              </Typography>
            )}
          </Stack>
          {item.body && (
            <Typography
              sx={{
                fontSize: 13,
                lineHeight: 1.6,
                color: 'text.secondary',
                whiteSpace: 'pre-wrap',
                overflowWrap: 'anywhere',
                wordBreak: 'break-word'
              }}
            >
              {item.body}
            </Typography>
          )}
          {showWhiteboardPreview && (
            <Box
              sx={{
                mt: item.body ? 0.9 : 0.35,
                width: 'min(320px, 100%)',
                borderRadius: 1.5,
                overflow: 'hidden',
                border: theme.palette.mode === 'dark'
                  ? '1px solid rgba(157,157,165,0.16)'
                  : '1px solid rgba(22,22,24,0.08)',
                bgcolor: theme.palette.mode === 'dark'
                  ? 'rgba(22,22,24,0.2)'
                  : 'rgba(255,255,255,0.56)',
                boxShadow: theme.palette.mode === 'dark'
                  ? 'inset 0 1px 0 rgba(255,255,255,0.04)'
                  : 'inset 0 1px 0 rgba(255,255,255,0.72)'
              }}
            >
              <Box
                component="img"
                src={item.whiteboardPreviewUrl}
                alt={tr('画布缩略预览')}
                onError={() => onPreviewError(item.whiteboardPreviewUrl)}
                sx={{
                  width: '100%',
                  height: 164,
                  objectFit: 'cover',
                  display: 'block',
                  bgcolor: theme.palette.mode === 'dark'
                    ? 'rgba(22,22,24,0.36)'
                    : 'rgba(242,242,243,0.9)'
                }}
              />
              <Stack
                direction="row"
                spacing={0.75}
                alignItems="center"
                sx={{
                  px: 1,
                  py: 0.55,
                  bgcolor: theme.palette.mode === 'dark'
                    ? 'rgba(11,11,12,0.18)'
                    : 'rgba(255,255,255,0.62)'
                }}
              >
                <Typography sx={{ fontSize: 11.5, fontWeight: 600, color: 'text.primary' }}>{tr('画布预览')}</Typography>
              </Stack>
            </Box>
          )}
          <TimelineAudioPlayers audios={timelineAudios} resolved={resolvedAudios} sx={{ mt: 0.75 }} />
          {hiddenAudioCount > 0 && (
            <Typography sx={{ mt: 0.45, fontSize: 12, color: 'text.secondary' }}>{tr('还有 {0} 段录音', hiddenAudioCount)}</Typography>
          )}
          {timelineFiles.length > 0 && (
            <Stack spacing={0.5} sx={{ mt: 0.75 }}>
              {timelineFiles.map((file, index) => (
                <Chip
                  key={`${file.url}-${index}`}
                  icon={<AttachFile fontSize="small" />}
                  label={file.label}
                  size="small"
                  variant="outlined"
                  component="a"
                  href={file.url}
                  clickable
                  onClick={(event) => onOpenLink(event, file.url)}
                  sx={{ alignSelf: 'flex-start', borderRadius: 1, maxWidth: 240 }}
                />
              ))}
            </Stack>
          )}
    {item.references?.length > 0 && (
            <Stack direction="row" spacing={0.5} useFlexGap sx={{ mt: 0.75, flexWrap: 'wrap' }}>
              {item.references.map((reference, index) => (
                <Chip
                  key={`${reference.url}-${index}`}
                  icon={reference.kind === 'whiteboard' ? <Brush fontSize="small" /> : reference.kind.startsWith('todo') ? <AddTask fontSize="small" /> : <Notes fontSize="small" />}
                  label={reference.label}
                  size="small"
                  variant="outlined"
                  clickable
                  onClick={(event) => onOpenLink(event, reference.url)}
                  sx={{ borderRadius: 1, maxWidth: 240 }}
                />
              ))}
            </Stack>
          )}
          {hiddenFileCount > 0 && (
            <Typography sx={{ mt: 0.45, fontSize: 12, color: 'text.secondary' }}>{tr('还有 {0} 个附件', hiddenFileCount)}</Typography>
          )}
          {timelineImages.length > 0 && (
            <Box
              sx={{
                mt: 1,
                display: 'grid',
                gridTemplateColumns: `repeat(${Math.min(timelineImages.length, 2)}, minmax(88px, 1fr))`,
                gap: 0.75,
                maxWidth: 260
              }}
            >
              {timelineImages.map((src, index) => {
                const displaySrc = displayImageSrc(src)
                if (!displaySrc) return null
                return (
                  <Box
                    key={`${src}-${index}`}
                    component="img"
                    src={displaySrc}
                    alt={tr('时间轴图片预览')}
                    onClick={(event) => {
                      event.stopPropagation()
                      onPreviewImage(displaySrc)
                    }}
                    sx={{
                      width: '100%',
                      height: 92,
                      objectFit: 'cover',
                      borderRadius: 1,
                      border: theme.palette.mode === 'dark' ? '1px solid rgba(157,157,165,0.18)' : '1px solid rgba(22,22,24,0.08)',
                      bgcolor: theme.palette.mode === 'dark' ? 'rgba(157,157,165,0.08)' : 'rgba(22,22,24,0.03)',
                      cursor: 'zoom-in'
                    }}
                  />
                )
              })}
            </Box>
          )}
          {hiddenImageCount > 0 && (
            <Typography sx={{ mt: 0.5, fontSize: 12, color: 'text.secondary' }}>{tr('还有 {0} 张图片', hiddenImageCount)}</Typography>
          )}
          <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mt: 0.8, color: 'text.secondary', opacity: 0.78 }}>
            {clock && <Typography sx={{ fontSize: 11 }}>{clock}</Typography>}
            {item.pinned && <Typography sx={{ fontSize: 11 }}>{tr('置顶')}</Typography>}
            {item.tags?.slice(0, 2).map((tag) => (
              <Typography key={tag} sx={{ fontSize: 11 }}>#{tag}</Typography>
            ))}
          </Stack>
          {assistantItems?.length > 0 && <AssistantBubble items={assistantItems} actions={assistant} />}
        </Box>
      </Box>
    </Box>
  )
}

export default memo(TimelineBubble)
