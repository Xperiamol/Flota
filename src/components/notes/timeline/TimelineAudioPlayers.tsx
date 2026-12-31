import { tr } from '../../../utils/tr.ts'
import { Box, Stack, Typography } from '@mui/material'
import MarkdownPreview from '../../editor/MarkdownPreview'

const AUDIO_PREVIEW_SX = { height: 'auto', overflow: 'visible', p: 0 }

/** 录音播放器：resolved 是「录音地址 → { url, missing }」，还没解析到的显示加载中 */
export default function TimelineAudioPlayers({ audios = [], resolved: sources, sx }: { audios?: any[]; resolved: any; sx?: any }) {
  if (!audios.length) return null

  return (
    <Stack spacing={0.75} sx={sx}>
      {audios.map((src, index) => {
        const resolved = sources[src]
        const itemKey = `${src}-${index}`

        if (resolved?.missing) {
          return (
            <Box
              key={itemKey}
              onClick={(event) => event.stopPropagation()}
              sx={{
                px: 1.25,
                py: 0.9,
                borderRadius: 1.5,
                bgcolor: 'action.hover',
                color: 'text.secondary',
                fontSize: 13
              }}
            >{tr('录音文件缺失')}</Box>
          )
        }

        if (!resolved?.url) {
          return (
            <Typography key={itemKey} sx={{ fontSize: 13, color: 'text.secondary' }}>{tr('录音加载中...')}</Typography>
          )
        }

        return (
          <Box
            key={itemKey}
            onClick={(event) => event.stopPropagation()}
            sx={{
              width: 'min(460px, 100%)',
              '& .markdown-preview-content': {
                height: 'auto',
                overflow: 'visible',
                p: 0,
                fontFamily: 'inherit'
              }
            }}
          >
            <MarkdownPreview
              content={tr('![录音]({0})', resolved.url)}
              showAudioTranscription={false}
              sx={AUDIO_PREVIEW_SX}
            />
          </Box>
        )
      })}
    </Stack>
  )
}
