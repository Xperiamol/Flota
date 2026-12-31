import { tr } from '../../utils/tr.ts'
import {
  Box,
  Toolbar,
  Typography,
  IconButton,
  Button,
  Divider,
  Chip,
  Fade
} from '@mui/material';
import {
  SelectAll as SelectAllIcon,
  Clear as ClearIcon,
  Delete as DeleteIcon,
  Close as CloseIcon
} from '../common/AppIcons';
import { FlotaTagIcon as LabelIcon } from '../common/FlotaIcons';
import BatchExportButton from '../notes/BatchExportButton';
import { glassSx } from '../../styles/materials'

interface MultiSelectToolbarProps {
  visible?: boolean
  inline?: boolean
  selectedCount?: number
  totalCount?: number
  onSelectAll?: () => void
  onSelectNone?: () => void
  onDelete?: () => unknown
  onSetTags?: () => unknown
  onClose?: () => void
  itemType?: string
  exportNoteIds?: any[]
  customActions?: Array<{ key?: string; label: React.ReactNode; onClick: () => unknown; icon?: React.ReactNode; [extra: string]: any }>
}

/**
 * 通用多选工具栏组件
 * 遵循SOLID原则，提供独立的多选操作界面
 * @param {Object} props - 组件属性
 * @param {boolean} props.visible - 是否显示工具栏
 * @param {number} props.selectedCount - 选中项目数量
 * @param {number} props.totalCount - 总项目数量
 * @param {Function} props.onSelectAll - 全选回调
 * @param {Function} props.onSelectNone - 取消全选回调
 * @param {Function} props.onDelete - 删除回调
 * @param {Function} props.onSetTags - 设置标签回调
 * @param {Function} props.onClose - 关闭多选模式回调
 * @param {string} props.itemType - 项目类型（用于显示文本）
 * @param {Array} props.customActions - 自定义操作按钮
 */
const MultiSelectToolbar = ({
  visible = false,
  inline = false,
  selectedCount = 0,
  totalCount = 0,
  onSelectAll,
  onSelectNone,
  onDelete,
  onSetTags,
  onClose,
  itemType = '项目',
  exportNoteIds,
  customActions = []
}: MultiSelectToolbarProps) => {
  const isAllSelected = selectedCount === totalCount && totalCount > 0;

  const actionButtonSx = {
    color: 'inherit',
    textTransform: 'none',
    minWidth: 'auto',
    height: 28,
    px: 1,
    borderRadius: '9px',
    border: '1px solid',
    borderColor: 'rgba(157,157,165,0.28)',
    fontWeight: 600,
    fontSize: '0.75rem',
    lineHeight: 1,
    '&:hover': {
      borderColor: 'rgba(157,157,165,0.45)',
      backgroundColor: 'rgba(255,255,255,0.12)'
    },
    '& .MuiButton-startIcon': {
      mr: 0.5,
      '& .MuiSvgIcon-root': {
        fontSize: 16
      }
    },
    '&.Mui-disabled': {
      color: 'rgba(255,255,255,0.55)',
      borderColor: 'rgba(255,255,255,0.2)'
    }
  };

  const dangerButtonSx = {
    ...actionButtonSx,
    borderColor: 'rgba(255,255,255,0.45)',
    '&:hover': {
      borderColor: 'error.main',
      backgroundColor: 'error.main',
      color: 'error.contrastText'
    }
  };
  
  if (!visible) {
    return null;
  }
  
  return (
    <Fade in={visible} timeout={200}>
      <Box
        sx={(theme) => inline ? { color: 'text.primary' } : ({
          borderBottom: 1,
          borderColor: theme.palette.mode === 'dark' ? 'rgba(157,157,165,0.14)' : 'rgba(22,22,24,0.08)',
          ...glassSx(theme, 'bar'),
          color: 'text.primary',
        })}
      >
        <Toolbar
          variant="dense"
          sx={{
            minHeight: inline ? 36 : 40,
            pl: inline ? 0 : 1,
            pr: 1.5,
            display: 'flex',
            alignItems: 'center',
            gap: 0.75
          }}
        >
          {/* 关闭按钮 */}
          <IconButton
            size="small"
            onClick={onClose}
            aria-label={tr('关闭多选')}
            sx={{
              color: 'inherit',
              ml: inline ? 0 : -1.6,
              width: 28,
              height: 28,
              flexShrink: 0,
              borderRadius: '9px'
            }}
          >
            <CloseIcon sx={{ fontSize: 18 }} />
          </IconButton>
          
          {/* 选中数量显示 */}
          <Typography variant="body2" sx={{ fontSize: '0.8125rem', fontWeight: 650, whiteSpace: 'nowrap' }}>{tr('已选择 {0} 个{1}', selectedCount, tr(itemType).toLowerCase())}</Typography>
          
          <Divider orientation="vertical" flexItem sx={{ mx: 0.25, borderColor: 'divider' }} />
          
          {/* 全选/取消全选 */}
          <Button
             size="small"
             startIcon={isAllSelected ? <ClearIcon /> : <SelectAllIcon />}
             onClick={isAllSelected ? onSelectNone : onSelectAll}
             sx={actionButtonSx}
           >
             {isAllSelected ? tr('取消全选') : tr('全选')}
           </Button>
          
          {/* 只有在有操作时显示分隔符 */}
          {(onDelete || onSetTags || exportNoteIds || customActions.length > 0) && (
            <Divider orientation="vertical" flexItem sx={{ mx: 0.25, borderColor: 'divider' }} />
          )}
          
          {/* 删除按钮 - 始终显示（如果提供） */}
          {onDelete && (
            <Button
              size="small"
              startIcon={<DeleteIcon />}
              onClick={onDelete}
              disabled={selectedCount === 0}
              sx={dangerButtonSx}
            >{tr('删除')}</Button>
          )}
          
          {/* 批量设置标签按钮 - 始终显示（如果提供） */}
          {onSetTags && (
            <Button
              size="small"
              startIcon={<LabelIcon />}
              onClick={onSetTags}
              disabled={selectedCount === 0}
              sx={actionButtonSx}
            >{tr('设置标签')}</Button>
          )}

          {exportNoteIds && (
            <BatchExportButton ids={exportNoteIds} sx={actionButtonSx} />
          )}
          
          {/* 自定义操作按钮 - 始终显示（如果提供） */}
          {customActions.map((action, index) => (
            <Button
              key={action.key || index}
              size="small"
              startIcon={action.icon}
              onClick={action.onClick}
              disabled={action.disabled || selectedCount === 0}
              sx={{
                ...actionButtonSx,
                ...action.sx
              }}
            >
              {action.label}
            </Button>
          ))}
          
          {/* 弹性空间 */}
          <Box sx={{ flexGrow: 1 }} />
          
          {/* 选中状态指示器 */}
          <Chip
            label={`${selectedCount}/${totalCount}`}
            size="small"
            variant="outlined"
            sx={{
              height: 24,
              borderColor: 'divider',
              color: 'inherit',
              fontSize: '0.7rem',
              fontWeight: 650,
              borderRadius: '8px'
            }}
          />
        </Toolbar>
      </Box>
    </Fade>
  );
};

export default MultiSelectToolbar;
