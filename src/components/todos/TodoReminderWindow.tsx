import { tr } from '../../utils/tr.ts'
import { useEffect, useMemo, useState } from 'react';
import { Box, Button, IconButton, Paper, Typography } from '@mui/material';

import {
  CheckRounded as CompleteIcon,
  CloseRounded as CloseIcon,
  OpenInNewRounded as OpenIcon,
  SnoozeRounded as SnoozeIcon
} from '../common/AppIcons';
import TimeZoneUtils from '../../utils/timeZoneUtils';
import { glassSx } from '../../styles/materials'
import type { Todo } from '../../types/models'

interface ReminderData {
  todo?: Partial<Todo>
  remainingCount?: number
  [extra: string]: any
}

const TodoReminderWindow = ({ initialData = {} }: { initialData?: ReminderData }) => {
  const [data, setData] = useState<ReminderData>(initialData || {});

  useEffect(() => {
    const previousHtmlBackground = document.documentElement.style.background;
    const previousBodyBackground = document.body.style.background;
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    return () => {
      document.documentElement.style.background = previousHtmlBackground;
      document.body.style.background = previousBodyBackground;
    };
  }, []);

  useEffect(() => {
    const unsubscribe = window.electronAPI?.todoReminder?.onUpdate?.((payload) => {
      if (payload) setData(payload);
    });
    return () => unsubscribe?.();
  }, []);

  return (
    <Box sx={{ width: '100vw', height: '100vh', boxSizing: 'border-box', bgcolor: 'transparent' }}>
      <TodoReminderCard data={data} />
    </Box>
  );
};

/** 到期提醒的卡片：桌面版放在小窗里，网页版浮在页面右上角 */
export const TodoReminderCard = ({ data }: { data: ReminderData }) => {
  const [pendingAction, setPendingAction] = useState(null);
  const todo: Partial<Todo> = data?.todo || {};

  useEffect(() => setPendingAction(null), [data]);

  const dueMeta = useMemo(() => {
    if (!todo?.due_date) return { label: tr('未设置截止时间'), overdue: false };
    const overdue = TimeZoneUtils.isOverdue(todo.due_date);
    return {
      overdue,
      label: `${overdue ? tr('已逾期') : tr('截止')} · ${TimeZoneUtils.formatForDisplay(todo.due_date, { shortFormat: true })}`
    };
  }, [todo?.due_date]);

  const sendAction = async (type, extra = {}) => {
    if (!window.electronAPI?.todoReminder?.action || pendingAction) return;
    setPendingAction(type);
    try {
      await window.electronAPI.todoReminder.action({ type, ...extra });
    } catch {
      setPendingAction(null);
    }
  };

  return (
      <Paper
        elevation={0}
        onDoubleClick={() => sendAction('open')}
        sx={(theme) => ({
          position: 'relative',
          width: '100%',
          height: '100%',
          boxSizing: 'border-box',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          px: 1.5,
          py: 1.25,
          ...glassSx(theme, 'window', { radius: 'lg' }),
        })}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', minHeight: 22, gap: 0.75 }}>
          <Typography sx={{ fontSize: 12, fontWeight: 650, color: dueMeta.overdue ? 'error.main' : 'text.secondary' }}>
            {dueMeta.label}
          </Typography>
          <Box sx={{ flex: 1 }} />
          {data?.remainingCount > 0 && (
            <Typography sx={{ fontSize: 11.5, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{tr('另有 {0} 项', data.remainingCount)}</Typography>
          )}
          <IconButton
            size="small"
            title={tr('忽略本次提醒')}
            disabled={Boolean(pendingAction)}
            onClick={() => sendAction('dismiss')}
            sx={{ width: 24, height: 24, borderRadius: '7px', color: 'text.secondary' }}
          >
            <CloseIcon sx={{ fontSize: 15 }} />
          </IconButton>
        </Box>

        <Typography
          title={todo?.content || ''}
          sx={{
            mt: 0.35,
            minHeight: 38,
            display: '-webkit-box',
            WebkitBoxOrient: 'vertical',
            WebkitLineClamp: 2,
            overflow: 'hidden',
            fontSize: 15.5,
            lineHeight: 1.3,
            fontWeight: 650,
            color: 'text.primary',
            letterSpacing: '-0.01em'
          }}
        >
          {todo?.content || tr('待办事项')}
        </Typography>

        <Box sx={{ mt: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 0.75 }}>
          <Button
            size="small"
            color="inherit"
            disabled={Boolean(pendingAction)}
            startIcon={<SnoozeIcon sx={{ fontSize: '16px !important' }} />}
            onClick={() => sendAction('snooze', { minutes: 10 })}
            sx={{ minHeight: 28, px: 1, borderRadius: '9px', color: 'text.secondary', fontSize: 12 }}
          >{tr('10 分钟后')}</Button>
          <IconButton
            size="small"
            title={tr('在 Flota 中打开')}
            disabled={Boolean(pendingAction)}
            onClick={() => sendAction('open')}
            sx={{ width: 28, height: 28, borderRadius: '9px', color: 'text.secondary', bgcolor: 'action.hover' }}
          >
            <OpenIcon sx={{ fontSize: 15 }} />
          </IconButton>
          <Button
            size="small"
            variant="contained"
            disableElevation
            disabled={Boolean(pendingAction)}
            startIcon={<CompleteIcon sx={{ fontSize: '16px !important' }} />}
            onClick={() => sendAction('complete')}
            sx={{ minHeight: 28, px: 1.25, borderRadius: '9px', fontSize: 12, fontWeight: 650 }}
          >{tr('完成')}</Button>
        </Box>
      </Paper>
  );
};

export default TodoReminderWindow;
