import { tr } from '../../utils/tr.ts'
import InlinePropertyButton from './InlinePropertyButton';
import { useState, useRef } from 'react';
import {
  Box,
  TextField,
  IconButton,
  Popover,
  Typography,
  Button,
  Divider,
  useTheme,
  Fade
} from '@mui/material';
import {
  Schedule as TimeIcon,
  Clear as ClearIcon,
  ChevronLeft as ChevronLeftIcon,
  ChevronRight as ChevronRightIcon
} from './AppIcons';
import { FlotaCalendarIcon as CalendarIcon } from './FlotaIcons';
import { format, parseISO, isValid, startOfMonth, endOfMonth, eachDayOfInterval, isSameMonth, isSameDay, addMonths, subMonths, startOfWeek, endOfWeek } from 'date-fns';
import { dateLocale } from '../../utils/dateLocale'

interface PickerPopoverProps {
  value?: string;
  onChange: (value: string) => void;
  onClose: () => void;
  anchorEl: Element | null;
}

// 自定义日期选择器组件
const CustomDatePicker = ({ value, onChange, onClose, anchorEl }: PickerPopoverProps) => {
  const theme = useTheme();
  const [currentMonth, setCurrentMonth] = useState(() => {
    if (value) {
      try {
        const date = typeof value === 'string' ? parseISO(value) : value;
        return isValid(date) ? date : new Date();
      } catch {
        return new Date();
      }
    }
    return new Date();
  });

  const [selectedDate, setSelectedDate] = useState(() => {
    if (value) {
      try {
        const date = typeof value === 'string' ? parseISO(value) : value;
        return isValid(date) ? date : null;
      } catch {
        return null;
      }
    }
    return null;
  });

  const monthStart = startOfMonth(currentMonth);
  const monthEnd = endOfMonth(currentMonth);
  const calendarStart = startOfWeek(monthStart, { weekStartsOn: 0 }); // 周日开始
  const calendarEnd = endOfWeek(monthEnd, { weekStartsOn: 0 });
  const days = eachDayOfInterval({ start: calendarStart, end: calendarEnd });

  const handleDateClick = (date) => {
    setSelectedDate(date);
    onChange(format(date, 'yyyy-MM-dd'));
    onClose();
  };

  const handlePrevMonth = () => {
    setCurrentMonth(subMonths(currentMonth, 1));
  };

  const handleNextMonth = () => {
    setCurrentMonth(addMonths(currentMonth, 1));
  };

  const handleToday = () => {
    const today = new Date();
    setCurrentMonth(today);
    setSelectedDate(today);
    onChange(format(today, 'yyyy-MM-dd'));
    onClose();
  };

  const handleClear = () => {
    setSelectedDate(null);
    onChange('');
    onClose();
  };

  return (
    <Popover
      open={Boolean(anchorEl)}
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={{
        vertical: 'bottom',
        horizontal: 'left',
      }}
      transformOrigin={{
        vertical: 'top',
        horizontal: 'left',
      }}
      slots={{ transition: Fade }}
      slotProps={{ transition: { timeout: 200 } }}
    >
      <Box
        sx={{
          p: 2,
          minWidth: 320,
        }}
      >
        {/* 月份导航 */}
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
          <IconButton
            onClick={handlePrevMonth}
            size="small"
            aria-label={tr('上个月')}
            sx={{
              borderRadius: 1, // Match smaller button radius
              '&:hover': {
                backgroundColor: theme.palette.action.hover,
              }
            }}
          >
            <ChevronLeftIcon />
          </IconButton>
          <Typography variant="h6" sx={{ fontWeight: 600 }}>
            {format(currentMonth, tr('yyyy年MM月'), { locale: dateLocale })}
          </Typography>
          <IconButton
            onClick={handleNextMonth}
            size="small"
            aria-label={tr('下个月')}
            sx={{
              borderRadius: 1, // Match smaller button radius
              '&:hover': {
                backgroundColor: theme.palette.action.hover,
              }
            }}
          >
            <ChevronRightIcon />
          </IconButton>
        </Box>

        {/* 星期标题 */}
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 0, mb: 1 }}>
          {[tr('日'), tr('一'), tr('二'), tr('三'), tr('四'), tr('五'), tr('六')].map((day) => (
            <Box
              key={day}
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                height: 32,
                fontSize: '0.875rem',
                fontWeight: 500,
                color: theme.palette.text.secondary,
              }}
            >
              {day}
            </Box>
          ))}
        </Box>

        {/* 日期网格 */}
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 0 }}>
          {days.map((day) => {
            const isSelected = selectedDate && isSameDay(day, selectedDate);
            const isToday = isSameDay(day, new Date());
            const isCurrentMonth = isSameMonth(day, currentMonth);

            return (
              <Button
                key={day.toString()}
                onClick={() => handleDateClick(day)}
                sx={{
                  minWidth: 0,
                  width: '100%',
                  height: 36,
                  borderRadius: '8px',
                  fontSize: '0.875rem',
                  backgroundColor: isSelected ? theme.palette.primary.main : 'transparent',
                  color: isSelected ? theme.palette.primary.contrastText : 
                         isToday ? theme.palette.primary.main : 
                         isCurrentMonth ? theme.palette.text.primary : theme.palette.text.disabled,
                  fontWeight: isToday ? 600 : 400,
                  '&:hover': {
                    backgroundColor: isSelected ? theme.palette.primary.dark : theme.palette.action.hover,
                  },
                }}
              >
                {format(day, 'd')}
              </Button>
            );
          })}
        </Box>

        <Divider sx={{ my: 2 }} />

        {/* 操作按钮 */}
        <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
          <Button
            onClick={handleClear}
            size="small"
            sx={{
              borderRadius: '8px',
              textTransform: 'none',
              color: theme.palette.text.secondary,
            }}
          >{tr('清除')}</Button>
          <Button
            onClick={handleToday}
            size="small"
            variant="outlined"
            sx={{
              borderRadius: '8px',
              textTransform: 'none',
            }}
          >{tr('今天')}</Button>
        </Box>
      </Box>
    </Popover>
  );
};

// 自定义时间选择器组件
const CustomTimePicker = ({ value, onChange, onClose, anchorEl }: PickerPopoverProps) => {
  const theme = useTheme();
  const [hours, setHours] = useState(() => {
    if (value) {
      const [h] = value.split(':');
      return parseInt(h, 10) || 0;
    }
    return 9; // 默认上午9点
  });
  const [minutes, setMinutes] = useState(() => {
    if (value) {
      const [, m] = value.split(':');
      return parseInt(m, 10) || 0;
    }
    return 0;
  });

  const handleConfirm = () => {
    const timeString = `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
    onChange(timeString);
    onClose();
  };

  const handleClear = () => {
    onChange('');
    onClose();
  };

  return (
    <Popover
      open={Boolean(anchorEl)}
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={{
        vertical: 'bottom',
        horizontal: 'left',
      }}
      transformOrigin={{
        vertical: 'top',
        horizontal: 'left',
      }}
      slots={{ transition: Fade }}
      slotProps={{ transition: { timeout: 200 } }}
    >
      <Box
        sx={{
          p: 3,
          minWidth: 280,
        }}
      >
        <Typography variant="h6" sx={{ mb: 3, fontWeight: 600, textAlign: 'center' }}>{tr('选择时间')}</Typography>

        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2, mb: 3 }}>
          {/* 小时选择 */}
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <Typography variant="body2" sx={{ mb: 1, color: theme.palette.text.secondary }}>{tr('时')}</Typography>
            <TextField
              type="number"
              value={hours}
              onChange={(e) => {
                const val = Math.max(0, Math.min(23, parseInt(e.target.value, 10) || 0));
                setHours(val);
              }}
              slotProps={{
                htmlInput: {
                  min: 0,
                  max: 23,
                  style: { textAlign: 'center', fontSize: '1.25rem', fontWeight: 600 }
                }
              }}
              sx={{
                width: 80,
                '& .MuiOutlinedInput-root': {
                  borderRadius: 1, // Match theme's borderRadius
                },
              }}
            />
          </Box>

          <Typography variant="h4" sx={{ color: theme.palette.text.secondary, mt: 3 }}>
            :
          </Typography>

          {/* 分钟选择 */}
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <Typography variant="body2" sx={{ mb: 1, color: theme.palette.text.secondary }}>{tr('分')}</Typography>
            <TextField
              type="number"
              value={minutes}
              onChange={(e) => {
                const val = Math.max(0, Math.min(59, parseInt(e.target.value, 10) || 0));
                setMinutes(val);
              }}
              slotProps={{
                htmlInput: {
                  min: 0,
                  max: 59,
                  step: 5,
                  style: { textAlign: 'center', fontSize: '1.25rem', fontWeight: 600 }
                }
              }}
              sx={{
                width: 80,
                '& .MuiOutlinedInput-root': {
                  borderRadius: 1, // Match theme's borderRadius
                },
              }}
            />
          </Box>
        </Box>

        {/* 快捷时间按钮 */}
        <Box sx={{ display: 'flex', gap: 1, mb: 3, flexWrap: 'wrap', justifyContent: 'center' }}>
          {[
            { label: '09:00', h: 9, m: 0 },
            { label: '12:00', h: 12, m: 0 },
            { label: '14:00', h: 14, m: 0 },
            { label: '18:00', h: 18, m: 0 },
          ].map(({ label, h, m }) => (
            <Button
              key={label}
              size="small"
              variant="outlined"
              // 快捷时间点一下就定下来，和点日期一样
              onClick={() => {
                onChange(label);
                onClose();
              }}
              sx={{
                borderRadius: '8px',
                textTransform: 'none',
                minWidth: 60,
              }}
            >
              {label}
            </Button>
          ))}
        </Box>

        <Divider sx={{ mb: 2 }} />

        {/* 操作按钮 */}
        <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
          <Button
            onClick={handleClear}
            size="small"
            sx={{
              borderRadius: '8px',
              textTransform: 'none',
              color: theme.palette.text.secondary,
            }}
          >{tr('清除')}</Button>
          <Button
            onClick={handleConfirm}
            size="small"
            variant="contained"
            sx={{
              borderRadius: '8px',
              textTransform: 'none',
            }}
          >{tr('确定')}</Button>
        </Box>
      </Box>
    </Popover>
  );
};

// 主要的日期时间选择器组件
interface DateTimePickerProps {
  dateValue?: string;
  timeValue?: string;
  onDateChange: (value: string) => void;
  onTimeChange: (value: string) => void;
  dateLabel?: string;
  timeLabel?: string;
  disableDate?: boolean;
  dense?: boolean;
  compact?: boolean;
  clearable?: boolean;
  sx?: object;
}

const DateTimePicker = ({ 
  dateValue, 
  timeValue, 
  onDateChange, 
  onTimeChange, 
  dateLabel = tr('截止日期'),
  timeLabel = tr('截止时间'),
  disableDate = false,
  // dense：紧凑一行（弹层里用，不显示上方标签）；clearable：是否显示清除按钮
  dense = false,
  compact = false,
  clearable = true,
  sx = {} 
}: DateTimePickerProps) => {
  const theme = useTheme();
  const PropertyButton = compact ? InlinePropertyButton : Button;
  const [dateAnchorEl, setDateAnchorEl] = useState(null);
  const [timeAnchorEl, setTimeAnchorEl] = useState(null);
  const dateButtonRef = useRef(null);
  const timeButtonRef = useRef(null);

  const handleDateClick = () => {
    if (!disableDate) {
      setDateAnchorEl(dateButtonRef.current);
    }
  };

  // 有日期才能选时间；日期被锁定（重复待办按周期走）时即使还没有日期也能选，由上层补上日期。
  // 以前这里只认 dateValue，而按钮的 disabled 又放开了重复待办：没有日期的「每天」待办点时间没有任何反应。
  const canPickTime = Boolean(dateValue) || disableDate
  const handleTimeClick = () => {
    if (canPickTime) {
      setTimeAnchorEl(timeButtonRef.current);
    }
  };

  const handleDateClose = () => {
    setDateAnchorEl(null);
  };

  const handleTimeClose = () => {
    setTimeAnchorEl(null);
  };

  const formatDisplayDate = (dateStr) => {
    if (!dateStr) return compact ? tr('截止日期') : tr('选择日期');
    try {
      const date = parseISO(dateStr);
      return format(date, compact ? 'MM/dd' : tr('yyyy年MM月dd日'), { locale: dateLocale });
    } catch {
      return tr('选择日期');
    }
  };

  const formatDisplayTime = (timeStr) => {
    if (!timeStr) return compact ? tr('时间') : tr('选择时间');
    return timeStr;
  };

  return (
    <Box sx={{ display: 'flex', gap: dense ? 1 : 2, ...sx }}>
      {/* 日期选择按钮 */}
      <Box sx={{ flex: dense ? 3 : 1, minWidth: 0 }}>
        {!dense && (
          <Typography variant="body2" sx={{ mb: 1, color: theme.palette.text.secondary }}>
            {dateLabel}
          </Typography>
        )}
        <Box sx={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <PropertyButton
            ref={dateButtonRef}
            aria-label={dateLabel}
            title={dateValue || dateLabel}
            onClick={handleDateClick}
            variant="outlined"
            disabled={disableDate}
            startIcon={<CalendarIcon />}
            sx={{
              width: '100%',
              justifyContent: 'flex-start',
              textTransform: 'none',
              borderRadius: dense ? '10px' : '12px',
              py: dense ? 0.625 : 1.5,
              px: dense ? 1.25 : 2,
              pr: dateValue && clearable ? (compact ? 3.5 : 6) : (dense ? 1.25 : 2),
              fontSize: dense ? 13 : undefined,
              whiteSpace: 'nowrap',
              color: dateValue ? theme.palette.text.primary : theme.palette.text.secondary,
              borderColor: theme.palette.divider,
              backgroundColor: theme.custom?.surface?.control,
              '&:hover': {
                borderColor: !disableDate ? theme.palette.primary.main : theme.palette.divider,
                backgroundColor: !disableDate
                  ? (theme.custom?.surface?.controlHover || theme.palette.action.hover)
                  : theme.custom?.surface?.control,
              },
              '&.Mui-disabled': {
                color: theme.palette.text.disabled,
                borderColor: theme.palette.action.disabled,
              },
            }}
          >
            {formatDisplayDate(dateValue)}
          </PropertyButton>
          {dateValue && !disableDate && clearable && (
            <IconButton
              size="small"
              onClick={(e) => {
                e.stopPropagation();
                onDateChange('');
                onTimeChange('');
              }}
              aria-label={tr('清除日期')}
              sx={{
                position: 'absolute',
                right: compact ? 2 : 8,
                top: '50%',
                transform: 'translateY(-50%)',
                p: 0.5,
                color: theme.palette.text.secondary,
                '&:hover': {
                  color: theme.palette.text.primary,
                },
              }}
            >
              <ClearIcon fontSize="small" />
            </IconButton>
          )}
        </Box>
      </Box>

      {/* 时间选择按钮 */}
      <Box sx={{ flex: dense ? 2 : 1, minWidth: 0 }}>
        {!dense && (
          <Typography variant="body2" sx={{ mb: 1, color: theme.palette.text.secondary }}>
            {timeLabel}
          </Typography>
        )}
        <Box sx={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <PropertyButton
            ref={timeButtonRef}
            aria-label={timeLabel}
            title={timeValue || timeLabel}
            onClick={handleTimeClick}
            variant="outlined"
            disabled={!canPickTime}
            startIcon={compact && timeValue ? undefined : <TimeIcon />}
            sx={{
              width: '100%',
              justifyContent: 'flex-start',
              textTransform: 'none',
              borderRadius: dense ? '10px' : '12px',
              py: dense ? 0.625 : 1.5,
              px: dense ? 1.25 : 2,
              pr: timeValue && clearable ? (compact ? 3.5 : 6) : (dense ? 1.25 : 2),
              fontSize: dense ? 13 : undefined,
              whiteSpace: 'nowrap',
              color: timeValue ? theme.palette.text.primary : theme.palette.text.secondary,
              borderColor: theme.palette.divider,
              backgroundColor: theme.custom?.surface?.control,
              '&:hover': {
                borderColor: canPickTime ? theme.palette.primary.main : theme.palette.divider,
                backgroundColor: canPickTime
                  ? (theme.custom?.surface?.controlHover || theme.palette.action.hover)
                  : theme.custom?.surface?.control,
              },
              '&.Mui-disabled': {
                color: theme.palette.text.disabled,
                borderColor: theme.palette.action.disabled,
              },
            }}
          >
            {formatDisplayTime(timeValue)}
          </PropertyButton>
          {timeValue && clearable && (
            <IconButton
              size="small"
              onClick={(e) => {
                e.stopPropagation();
                onTimeChange('');
              }}
              aria-label={tr('清除时间')}
              sx={{
                position: 'absolute',
                right: compact ? 2 : 8,
                top: '50%',
                transform: 'translateY(-50%)',
                p: 0.5,
                color: theme.palette.text.secondary,
                '&:hover': {
                  color: theme.palette.text.primary,
                },
              }}
            >
              <ClearIcon fontSize="small" />
            </IconButton>
          )}
        </Box>
      </Box>

      {/* 日期选择器弹窗 */}
      {/* 每次打开都重新挂载，弹层里显示的是当前值，而不是第一次打开时的值 */}
      <CustomDatePicker
        key={dateAnchorEl ? `date-open-${dateValue}` : 'date-closed'}
        value={dateValue}
        onChange={onDateChange}
        onClose={handleDateClose}
        anchorEl={dateAnchorEl}
      />

      {/* 时间选择器弹窗 */}
      <CustomTimePicker
        key={timeAnchorEl ? `time-open-${timeValue}` : 'time-closed'}
        value={timeValue}
        onChange={onTimeChange}
        onClose={handleTimeClose}
        anchorEl={timeAnchorEl}
      />
    </Box>
  );
};

export default DateTimePicker;
