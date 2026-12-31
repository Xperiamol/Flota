import { tr } from '../../utils/tr.ts'
import type { SxProps, Theme } from '@mui/material'
import React, { useState } from 'react'
import {
  Box,
  IconButton,
  Tooltip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Typography,
  CircularProgress,
  Alert
} from '@mui/material'
import {
  Image as ImageIcon,
  CloudUpload as UploadIcon,
  ContentPaste as PasteIcon
} from '../common/AppIcons'
import { imageAPI } from '../../api/imageAPI'

type InsertImage = (before: string, after?: string, placeholder?: string) => void

interface ImageUploadDialogProps {
  open: boolean
  onClose: () => void
  onImageInsert: InsertImage
}

const ImageUploadDialog = ({ open, onClose, onImageInsert }: ImageUploadDialogProps) => {
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')

  const handleFileSelect = async () => {
    try {
      setUploading(true)
      setError('')
      
      const result = await imageAPI.selectFile()
      const { imagePath, fileName } = result as { imagePath: string; fileName: string }
      
      // 插入markdown图片语法
      onImageInsert(`![${fileName}](${imagePath})`, '', '')
      onClose()
    } catch (error) {
      setError(error.message || tr('选择图片失败'))
    } finally {
      setUploading(false)
    }
  }

  const handlePasteFromClipboard = async () => {
    try {
      setUploading(true)
      setError('')
      
      const result = await imageAPI.saveFromClipboard()
      const { imagePath, fileName } = result as { imagePath: string; fileName: string }
      
      // 插入markdown图片语法
      onImageInsert(`![${fileName}](${imagePath})`, '', '')
      onClose()
    } catch (error) {
      setError(error.message || tr('从剪贴板粘贴图片失败'))
    } finally {
      setUploading(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{tr('插入图片')}</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, py: 2 }}>
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}
          
          <Button
            variant="outlined"
            startIcon={uploading ? <CircularProgress size={20} /> : <UploadIcon />}
            onClick={handleFileSelect}
            disabled={uploading}
            sx={{ p: 2 }}
          >
            <Box sx={{ textAlign: 'left' }}>
              <Typography variant="subtitle1">{tr('从文件选择')}</Typography>
              <Typography variant="body2" color="text.secondary">{tr('选择本地图片文件')}</Typography>
            </Box>
          </Button>

          <Button
            variant="outlined"
            startIcon={uploading ? <CircularProgress size={20} /> : <PasteIcon />}
            onClick={handlePasteFromClipboard}
            disabled={uploading}
            sx={{ p: 2 }}
          >
            <Box sx={{ textAlign: 'left' }}>
              <Typography variant="subtitle1">{tr('从剪贴板粘贴')}</Typography>
              <Typography variant="body2" color="text.secondary">{tr('粘贴剪贴板中的图片')}</Typography>
            </Box>
          </Button>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={uploading}>{tr('取消')}</Button>
      </DialogActions>
    </Dialog>
  )
}

interface ImageUploadButtonProps {
  onImageInsert: InsertImage
  disabled?: boolean
  sx?: SxProps<Theme>
}

const ImageUploadButton = ({ onImageInsert, disabled = false, sx }: ImageUploadButtonProps) => {
  const [dialogOpen, setDialogOpen] = useState(false)

  return (
    <>
      <Tooltip title={tr('插入图片')}>
        <span>
          <IconButton
            size="small"
            onClick={() => setDialogOpen(true)}
            disabled={disabled}
            sx={sx}
          >
            <ImageIcon />
          </IconButton>
        </span>
      </Tooltip>
      
      <ImageUploadDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onImageInsert={onImageInsert}
      />
    </>
  )
}

export default ImageUploadButton
