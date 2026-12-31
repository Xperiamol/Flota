import { tr } from '../../utils/tr.ts'
import React, { useEffect, useRef, useState } from 'react';
import { Box, CircularProgress, IconButton, LinearProgress, Tooltip, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import {
  CheckCircleRounded as CompletedIcon,
  ExpandMoreRounded as ExpandIcon,
  RadioButtonUncheckedRounded as PendingIcon
} from '../common/AppIcons';
import { glassSx } from '../../styles/materials'
import type { Todo } from '../../types/models'


interface SubtaskExpandButtonProps {
  subtasks?: Todo[]
  expanded?: boolean
  onToggle?: () => void
  size?: number
}

export const SubtaskExpandButton = React.memo(({
  subtasks = [],
  expanded = false,
  onToggle,
  size = 28
}: SubtaskExpandButtonProps) => {
  if (!subtasks.length) return null;

  const completedCount = subtasks.filter((subtask) => Boolean(subtask.is_completed)).length;
  const progress = Math.round((completedCount / subtasks.length) * 100);
  const title = expanded
    ? tr('收起子任务（{0}/{1}）', completedCount, subtasks.length)
    : tr('展开子任务（{0}/{1}）', completedCount, subtasks.length);

  return (
    <Tooltip title={title} enterDelay={450}>
      <IconButton
        className="row-inline-action"
        size="small"
        aria-label={title}
        aria-expanded={expanded}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          onToggle?.();
        }}
        sx={{
          width: size,
          height: size,
          p: 0,
          position: 'relative',
          color: progress === 100 ? 'success.main' : 'text.secondary',
          '&:hover': { bgcolor: 'action.hover' }
        }}
      >
        <CircularProgress
          variant="determinate"
          value={100}
          size={size - 2}
          thickness={2.25}
          sx={{ position: 'absolute', color: 'action.selected' }}
        />
        <CircularProgress
          variant="determinate"
          value={progress}
          size={size - 2}
          thickness={2.25}
          sx={{
            position: 'absolute',
            color: progress === 100 ? 'success.main' : 'primary.main',
            transition: 'color 180ms ease',
            '& .MuiCircularProgress-circle': {
              transition: 'stroke-dashoffset 320ms cubic-bezier(0.32,0.72,0,1)'
            }
          }}
        />
        <ExpandIcon
          sx={{
            fontSize: size * 0.58,
            transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)',
            transition: 'transform 180ms cubic-bezier(0.32,0.72,0,1)'
          }}
        />
      </IconButton>
    </Tooltip>
  );
});

interface InlineSubtaskListProps {
  subtasks?: Todo[]
  onToggle?: (subtask: Todo) => void
  busyIds?: Set<any>
  compact?: boolean
  sx?: any
}

const InlineSubtaskList = ({
  subtasks = [],
  onToggle,
  busyIds = new Set(),
  compact = false,
  sx
}: InlineSubtaskListProps) => {
  const completedCount = subtasks.filter((subtask) => Boolean(subtask.is_completed)).length;
  const progress = subtasks.length > 0
    ? Math.round((completedCount / subtasks.length) * 100)
    : 0;
  const previousProgressRef = useRef(progress);
  const [displayProgress, setDisplayProgress] = useState(progress);

  useEffect(() => {
    const from = previousProgressRef.current;
    previousProgressRef.current = progress;
    if (from === progress || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setDisplayProgress(progress);
      return undefined;
    }

    let frameId: number;
    const startedAt = performance.now();
    const tick = (now: number) => {
      const elapsed = Math.min(1, (now - startedAt) / 320);
      const eased = 1 - Math.pow(1 - elapsed, 3);
      setDisplayProgress(Math.round(from + (progress - from) * eased));
      if (elapsed < 1) frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [progress]);

  if (!subtasks.length) return null;

  return (
    <Box
      onClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      sx={(theme) => ({
        mt: 0.375,
        mb: 0.75,
        ml: compact ? 1.25 : 1.5,
        mr: compact ? 0.75 : 1,
        minWidth: 0,
        ...(typeof sx === 'function' ? sx(theme) : sx)
      })}
    >
      <Box
        role="list"
        aria-label={tr('子任务')}
        sx={(theme) => ({
          minWidth: 0,
          overflow: 'hidden',
          ...glassSx(theme, 'chip', { radius: 'md' }),
        })}
      >
        {subtasks.map((subtask, index) => {
          const completed = Boolean(subtask.is_completed);
          const busy = busyIds.has(subtask.id);

          return (
            <Box
              key={subtask.id}
              role="listitem"
              tabIndex={0}
              onDoubleClick={(event) => {
                if (!(event.target as HTMLElement).closest('button')) onToggle?.(subtask);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onToggle?.(subtask);
                }
              }}
              sx={{
                display: 'grid',
                gridTemplateColumns: '26px minmax(0, 1fr)',
                alignItems: 'center',
                columnGap: 0.5,
                minHeight: compact ? 31 : 35,
                px: 0.75,
                borderTop: index === 0 ? 'none' : '1px solid',
                borderColor: 'divider',
                userSelect: 'none',
                outline: 'none',
                transition: 'background-color 160ms ease',
                '&:hover, &:focus-visible': { bgcolor: 'action.hover' }
              }}
            >
              <IconButton
                size="small"
                disabled={busy}
                aria-label={completed ? tr('取消完成子任务：{0}', subtask.content) : tr('完成子任务：{0}', subtask.content)}
                onClick={() => onToggle?.(subtask)}
                sx={{ width: 26, height: 26, p: 0 }}
              >
                {busy ? (
                  <CircularProgress size={14} thickness={5} />
                ) : completed ? (
                  <CompletedIcon sx={{ fontSize: 17, color: 'success.main' }} />
                ) : (
                  <PendingIcon sx={{ fontSize: 17, color: 'text.disabled' }} />
                )}
              </IconButton>

              <Typography
                variant="body2"
                title={subtask.content}
                noWrap
                sx={{
                  minWidth: 0,
                  fontSize: compact ? '0.76rem' : '0.8rem',
                  lineHeight: 1.25,
                  fontWeight: completed ? 500 : 550,
                  color: completed ? 'text.secondary' : 'text.primary',
                  textDecoration: completed ? 'line-through' : 'none',
                  opacity: completed ? 0.68 : 1
                }}
              >
                {subtask.content}
              </Typography>
            </Box>
          );
        })}

        <Box
          sx={(theme) => ({
            display: 'flex',
            alignItems: 'center',
            gap: 0.75,
            minHeight: 20,
            px: 1,
            py: 0.5,
            borderTop: `1px solid ${alpha(theme.palette.text.primary, theme.palette.mode === 'dark' ? 0.075 : 0.055)}`,
            bgcolor: alpha(theme.palette.text.primary, theme.palette.mode === 'dark' ? 0.018 : 0.012)
          })}
        >
          <LinearProgress
            variant="determinate"
            value={progress}
            aria-label={tr('子任务进度 {0}%', progress)}
            sx={{
              flex: 1,
              minWidth: 24,
              height: 3,
              borderRadius: 999,
              bgcolor: 'action.selected',
              '& .MuiLinearProgress-bar': {
                borderRadius: 999,
                bgcolor: progress === 100 ? 'success.main' : 'primary.main',
                transition: 'transform 320ms cubic-bezier(0.32,0.72,0,1), background-color 180ms ease'
              }
            }}
          />
          <Typography
            variant="caption"
            sx={{
              flexShrink: 0,
              color: progress === 100 ? 'success.main' : 'text.secondary',
              fontSize: '0.66rem',
              lineHeight: 1,
              fontWeight: 650,
              letterSpacing: '0.01em',
              fontVariantNumeric: 'tabular-nums'
            }}
          >
            {completedCount}/{subtasks.length} · {displayProgress}%
          </Typography>
        </Box>
      </Box>
    </Box>
  );
};

export default React.memo(InlineSubtaskList);
