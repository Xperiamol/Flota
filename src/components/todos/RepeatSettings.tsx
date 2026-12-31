import { tr } from '../../utils/tr.ts'
import InlinePropertyButton from '../common/InlinePropertyButton';
import { useState, useEffect } from 'react';
import {
  Box,
  Button,
  Typography,
  Popover,
  Grid,
  IconButton,
  TextField,
  useTheme,
  Fade
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import {
  Repeat as RepeatIcon,
  CalendarToday as CalendarIcon,
  ExpandMore as ExpandMoreIcon
} from '../common/AppIcons';

interface RepeatValue {
  repeat_type?: string
  repeat_interval?: number | null
  repeat_days?: string
  [extra: string]: any
}

interface RepeatSettingsProps {
  value?: RepeatValue
  onChange: (value: RepeatValue) => void
  compact?: boolean
}

const RepeatSettings = ({ value = {}, onChange, compact = false }: RepeatSettingsProps) => {
  const PropertyButton = compact ? InlinePropertyButton : Button;
  const [repeatType, setRepeatType] = useState(value.repeat_type || 'none');
  const [repeatInterval, setRepeatInterval] = useState(value.repeat_interval || 1);
  const [repeatDays, setRepeatDays] = useState(value.repeat_days || '');
  const [isExpanded, setIsExpanded] = useState(false);

  useEffect(() => {
    setRepeatType(value.repeat_type || 'none');
    setRepeatInterval(value.repeat_interval || 1);
    setRepeatDays(value.repeat_days || '');
  }, [value]);

  const handleRepeatTypeChange = (type) => {
    setRepeatType(type);
    const newValue = {
      repeat_type: type,
      repeat_interval: type === 'none' ? null : repeatInterval,
      repeat_days: type === 'weekly' ? repeatDays : ''
    };
    onChange(newValue);
  };

  const handleIntervalChange = (interval) => {
    setRepeatInterval(interval);
    const newValue = {
      repeat_type: repeatType,
      repeat_interval: interval,
      repeat_days: repeatType === 'weekly' ? repeatDays : ''
    };
    onChange(newValue);
  };

  const handleDaysChange = (days) => {
    setRepeatDays(days);
    const newValue = {
      repeat_type: repeatType,
      repeat_interval: repeatInterval,
      repeat_days: days
    };
    onChange(newValue);
  };

  const toggleDay = (dayNumber) => {
    const currentDays = repeatDays ? repeatDays.split(',').map(d => parseInt(d)) : [];
    let newDays;
    
    if (currentDays.includes(dayNumber)) {
      newDays = currentDays.filter(d => d !== dayNumber);
    } else {
      newDays = [...currentDays, dayNumber].sort((a, b) => a - b);
    }
    
    handleDaysChange(newDays.join(','));
  };

  const getRepeatDisplayText = () => {
    if (repeatType === 'none') return tr('不重复');
    
    const intervalText = repeatInterval > 1 ? tr('每{0}', repeatInterval) : tr('每');
    
    switch (repeatType) {
      case 'daily':
        return tr('{0}天', intervalText);
      case 'weekly':
        if (repeatDays) {
          const dayNames = ['', tr('周一'), tr('周二'), tr('周三'), tr('周四'), tr('周五'), tr('周六'), tr('周日')];
          const days = repeatDays.split(',').map(d => parseInt(d));
          const dayTexts = days.map(d => dayNames[d]).join(tr('、'));
          return tr('{0}周的{1}', intervalText, dayTexts);
        }
        return tr('{0}周', intervalText);
      case 'monthly':
        return tr('{0}月', intervalText);
      case 'yearly':
        return tr('{0}年', intervalText);
      default:
        return tr('自定义');
    }
  };

  const dayNames = [
    { number: 1, name: tr('周一'), short: tr('一') },
    { number: 2, name: tr('周二'), short: tr('二') },
    { number: 3, name: tr('周三'), short: tr('三') },
    { number: 4, name: tr('周四'), short: tr('四') },
    { number: 5, name: tr('周五'), short: tr('五') },
    { number: 6, name: tr('周六'), short: tr('六') },
    { number: 7, name: tr('周日'), short: tr('日') }
  ];

  const selectedDays = repeatDays ? repeatDays.split(',').map(d => parseInt(d)) : [];

  const theme = useTheme();
  const [anchorEl, setAnchorEl] = useState(null);

  const handleClick = (event) => {
    setAnchorEl(event.currentTarget);
    setIsExpanded(true);
  };

  const handleClose = () => {
    setAnchorEl(null);
    setIsExpanded(false);
  };

  return (
    <Box sx={{ flex: 1, minWidth: 0, mb: compact ? 0 : 3 }}>
      {!compact && <Typography variant="body2" sx={{ mb: 1, color: theme.palette.text.secondary }}>{tr('重复设置')}</Typography>}
      <PropertyButton
        onClick={handleClick}
        aria-label={tr('重复规则')}
        title={getRepeatDisplayText()}
        variant="outlined"
        startIcon={<RepeatIcon />}
        endIcon={<ExpandMoreIcon sx={{ transform: isExpanded ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s' }} />}
        sx={{
          width: '100%',
          justifyContent: compact ? 'flex-start' : 'space-between',
          minWidth: 0,
          height: compact ? 34 : undefined,
          fontSize: compact ? 12.5 : undefined,
          '& .MuiButton-startIcon': compact ? { mr: 0.5, '& .MuiSvgIcon-root': { fontSize: 17 } } : {},
          '& .MuiButton-endIcon': compact ? { ml: 'auto', '& .MuiSvgIcon-root': { fontSize: 16 } } : {},
          textTransform: 'none',
          borderRadius: '12px',
          py: compact ? 0.5 : 1.5,
          px: compact ? 0.75 : 2,
          color: repeatType !== 'none' ? theme.palette.text.primary : theme.palette.text.secondary,
          borderColor: compact ? 'transparent' : theme.palette.divider,
          backgroundColor: compact ? 'transparent' : theme.custom?.surface?.control,
          '&:hover': {
            borderColor: theme.palette.primary.main,
            backgroundColor: theme.custom?.surface?.controlHover || theme.palette.action.hover,
          },
        }}
      >
        <Box component="span" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{getRepeatDisplayText()}</Box>
      </PropertyButton>

      <Popover
        open={Boolean(anchorEl)}
        anchorEl={anchorEl}
        onClose={handleClose}
        anchorOrigin={{
          vertical: 'bottom',
          horizontal: 'left',
        }}
        transformOrigin={{
          vertical: 'top',
          horizontal: 'left',
        }}
        slots={{ transition: Fade }}
        slotProps={{
          paper: {
            sx: {
              mt: 1,
              minWidth: 320,
              maxWidth: 400,
            }
          }
        }}
      >
        <Box sx={{ p: 3 }}>
          {/* 重复类型选择 */}
          <Box sx={{ mb: 3 }}>
            <Typography variant="subtitle2" sx={{ mb: 2, color: theme.palette.text.primary }}>{tr('重复类型')}</Typography>
            <Grid container spacing={1}>
              {[
                { value: 'none', label: tr('不重复') },
                { value: 'daily', label: tr('每天') },
                { value: 'weekly', label: tr('每周') },
                { value: 'monthly', label: tr('每月') },
                { value: 'yearly', label: tr('每年') }
              ].map(option => (
                <Grid size={6} key={option.value}>
                  <Button
                    variant={repeatType === option.value ? 'contained' : 'outlined'}
                    size="small"
                    onClick={() => handleRepeatTypeChange(option.value)}
                    sx={{
                      width: '100%',
                      textTransform: 'none',
                      borderRadius: '8px',
                      py: 1,
                    }}
                  >
                    {option.label}
                  </Button>
                </Grid>
              ))}
            </Grid>
          </Box>

          {/* 重复间隔 */}
          {repeatType !== 'none' && (
            <Box sx={{ mb: 3 }}>
              <Typography variant="subtitle2" sx={{ mb: 2, color: theme.palette.text.primary }}>{tr('重复间隔')}</Typography>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Typography variant="body2" sx={{ color: theme.palette.text.secondary }}>{tr('每')}</Typography>
                <TextField
                  type="number"
                  size="small"
                  value={repeatInterval}
                  onChange={(e) => handleIntervalChange(parseInt(e.target.value) || 1)}
                  slotProps={{ htmlInput: { min: 1, max: 365, inputMode: 'numeric' } }}
                  sx={{ width: 96 }}
                  aria-label={tr('重复间隔')}
                />
                <Typography variant="body2" sx={{ color: theme.palette.text.secondary }}>
                  {repeatType === 'daily' && tr('天')}
                  {repeatType === 'weekly' && tr('周')}
                  {repeatType === 'monthly' && tr('月')}
                  {repeatType === 'yearly' && tr('年')}
                </Typography>
              </Box>
            </Box>
          )}

          {/* 周重复的天数选择 */}
          {repeatType === 'weekly' && (
            <Box sx={{ mb: 3 }}>
              <Typography variant="subtitle2" sx={{ mb: 2, color: theme.palette.text.primary }}>{tr('重复日期')}</Typography>
              <Box sx={{ display: 'flex', gap: 0.5 }}>
                {dayNames.map(day => (
                  <IconButton
                    key={day.number}
                    size="small"
                    onClick={() => toggleDay(day.number)}
                    title={day.name}
                    sx={{
                      width: 32,
                      height: 32,
                      fontSize: '12px',
                      borderRadius: '50%',
                      border: `1px solid ${selectedDays.includes(day.number) ? theme.palette.primary.main : theme.palette.divider}`,
                      backgroundColor: selectedDays.includes(day.number) ? theme.palette.primary.main : 'transparent',
                      color: selectedDays.includes(day.number) ? theme.palette.primary.contrastText : theme.palette.text.primary,
                      '&:hover': {
                        backgroundColor: selectedDays.includes(day.number) ? theme.palette.primary.dark : theme.palette.action.hover,
                      },
                    }}
                  >
                    {day.short}
                  </IconButton>
                ))}
              </Box>
              {selectedDays.length === 0 && (
                <Typography variant="caption" sx={{ color: theme.palette.text.secondary, mt: 1 }}>{tr('请选择至少一天')}</Typography>
              )}
            </Box>
          )}

          {/* 重复说明 */}
          {repeatType !== 'none' && (
            <Box sx={{ 
              p: 2, 
              borderRadius: '12px',
              backgroundColor: theme.custom?.surface?.control,
              border: `1px solid ${alpha(theme.palette.primary.main, 0.2)}`,
            }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <CalendarIcon sx={{ fontSize: 16, color: theme.palette.primary.main }} />
                <Typography variant="caption" sx={{ color: theme.palette.text.secondary }}>{tr('任务完成后将自动创建下次重复任务')}</Typography>
              </Box>
            </Box>
          )}
        </Box>
      </Popover>
    </Box>
  );
};

export default RepeatSettings;
