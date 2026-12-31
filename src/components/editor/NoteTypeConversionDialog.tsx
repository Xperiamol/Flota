import { tr } from '../../utils/tr.ts'
import React from 'react'
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Button,
  Alert,
  Box
} from '@mui/material'
import { Info as InfoIcon } from '../common/AppIcons'
import FlotaAIIcon from '../common/FlotaAIIcon'

/** 五彩转圈 + 逐点文字加载指示器 */
function AiLoadingIndicator({ text }: { text?: string }) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', py: 4, gap: 2.5 }}>
      <Box sx={{
        width: 48, height: 48, borderRadius: '50%',
        background: 'conic-gradient(#f44336, #ff9800, #ffeb3b, #4caf50, #2196f3, #9c27b0, #f44336)',
        mask: 'radial-gradient(farthest-side, transparent 63%, black 63%)',
        WebkitMask: 'radial-gradient(farthest-side, transparent 63%, black 63%)',
        animation: 'ntcd-spin 0.9s linear infinite',
        '@keyframes ntcd-spin': { '100%': { transform: 'rotate(360deg)' } },
      }} />
      <Box sx={{ fontSize: 14, color: 'text.secondary', display: 'flex', alignItems: 'baseline' }}>
        {text || tr('AI 转换中')}
        <Box component="span" sx={{
          display: 'inline-flex', ml: '1px',
          '& .ntcd-dot': { opacity: 0, animation: 'ntcd-dot 1.5s infinite' },
          '& .ntcd-dot:nth-of-type(2)': { animationDelay: '0.5s' },
          '& .ntcd-dot:nth-of-type(3)': { animationDelay: '1s' },
          '@keyframes ntcd-dot': { '0%,66%,100%': { opacity: 0 }, '33%': { opacity: 1 } },
        }}>
          <span className="ntcd-dot">.</span>
          <span className="ntcd-dot">.</span>
          <span className="ntcd-dot">.</span>
        </Box>
      </Box>
    </Box>
  )
}

interface NoteTypeConversionDialogProps {
  open: boolean
  onClose: (result: boolean | 'ai') => void
  conversionType?: string | null
  noteTitle?: string
  loading?: boolean
  loadingText?: string
}

/**
 * 笔记类型转换确认对话框
 * 用于 Markdown 和画布笔记之间的类型转换确认
 * onClose 回调参数: false=取消, true=普通转换, 'ai'=AI智能转换
 */
const NoteTypeConversionDialog = ({ 
  open, 
  onClose, 
  conversionType, 
  noteTitle,
  loading = false,
  loadingText = '',
}: NoteTypeConversionDialogProps) => {
  const isMarkdownToWhiteboard = conversionType === 'markdown-to-whiteboard'
  
  const handleConfirm = () => { onClose(true) }
  const handleAIConvert = () => { onClose('ai') }
  const handleCancel = () => { onClose(false) }
  
  return (
    <Dialog
      open={open}
      onClose={loading ? undefined : handleCancel}
      disableEscapeKeyDown={loading}
      maxWidth="sm"
      fullWidth
      aria-labelledby="conversion-dialog-title"
    >
      <DialogTitle id="conversion-dialog-title">
        {isMarkdownToWhiteboard 
          ? tr('转换为画布笔记') 
          : tr('转换为 Markdown 笔记')}
      </DialogTitle>
      
      <DialogContent>
        {loading ? (
          <AiLoadingIndicator text={loadingText} />
        ) : (
          <>
            <DialogContentText gutterBottom>{tr('将笔记')}{' '}<strong>"{noteTitle || tr('未命名笔记')}"</strong>{' '}{tr('转换为')}{isMarkdownToWhiteboard ? tr('画布') : 'Markdown'}{tr('笔记：')}</DialogContentText>
            {isMarkdownToWhiteboard ? (
              <Alert severity="info" icon={<InfoIcon />} sx={{ mt: 2, mb: 2 }}>
                <Box component="ul" sx={{ margin: 0, paddingLeft: 2.5 }}>
                  <li>{tr('Markdown 文本内容将自动转换为画布文本框')}</li>
                  <li>{tr('标题将使用更大的字体显示（H1-H6）')}</li>
                  <li>{tr('列表、代码块、引用将被智能识别')}</li>
                  <li><strong>{tr('图片将自动转换为画布图片元素')}</strong></li>
                  <li>{tr('原始 Markdown 内容将被画布数据替代')}</li>
                </Box>
              </Alert>
            ) : (
              <Alert severity="info" icon={<InfoIcon />} sx={{ mt: 2, mb: 2 }}>
                <Box component="ul" sx={{ margin: 0, paddingLeft: 2.5 }}>
                  <li><strong>{tr('画布内容将智能转换为 Markdown')}</strong></li>
                  <li>{tr('文本框将按位置顺序转换为段落')}</li>
                  <li>{tr('大字体文本将自动识别为标题')}</li>
                  <li><strong>{tr('画布图片将保存并转换为 Markdown 图片语法')}</strong></li>
                  <li>{tr('绘图元素（线条、形状等）将被忽略')}</li>
                </Box>
              </Alert>
            )}
          </>
        )}
        
        {!loading && (
          <DialogContentText 
            sx={{ mt: 2 }}
            color="text.primary"
          >
            {isMarkdownToWhiteboard 
              ? tr('确定要继续转换吗？')
              : tr('确定要将画布内容转换为 Markdown 笔记吗？')
            }
          </DialogContentText>
        )}
      </DialogContent>
      
      {!loading && (
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={handleCancel} color="inherit">{tr('取消')}</Button>
          {isMarkdownToWhiteboard && (
            <Button onClick={handleAIConvert} variant="outlined" startIcon={<FlotaAIIcon sx={{ fontSize: 20 }} />}>{tr('AI 转换')}</Button>
          )}
          <Button onClick={handleConfirm} color="primary" variant="contained">{tr('确认转换')}</Button>
        </DialogActions>
      )}
    </Dialog>
  )
}

export default NoteTypeConversionDialog
