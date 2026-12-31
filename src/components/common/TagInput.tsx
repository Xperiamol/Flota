import { chipColors } from '../../utils/chipColors.ts'
import { tr } from '../../utils/tr.ts'
import { useState, useEffect, useRef } from 'react';
import {
  Box,
  Chip,
  InputBase,
  IconButton,
  CircularProgress,
  Tooltip,
  Typography
} from '@mui/material';
import { Clear as ClearIcon, Add as AddIcon } from './AppIcons';
import { FlotaTagIcon as TagIcon } from './FlotaIcons';
import { parseTags, formatTags, validateTags, getTagColor, normalizeTagSuggestions } from '../../utils/tagUtils';
import { usePluginExtensions } from '../../hooks/usePluginExtensions';
import logger from '../../utils/logger';
import FlotaAIIcon from './FlotaAIIcon';
import { isImeComposing } from '../../utils/imeUtils'

/**
 * 标签输入组件
 * 现代化布局：带边框字段内 chip 自动换行 + 输入框内联生长，下方常驻可点击建议云。
 * 支持自动完成、标签建议、验证、键盘操作、插件扩展。
 */
interface TagInputProps {
  value?: string
  onChange?: (value: string) => void
  placeholder?: string
  disabled?: boolean
  maxTags?: number
  showSuggestions?: boolean
  getSuggestions?: (query: string) => unknown
  noteContent?: string
  noteId?: string | number | null
  contextType?: string
  compact?: boolean
  sx?: object
}

const TagInput = ({
  value = '',
  onChange,
  placeholder = tr('添加标签…'),
  disabled = false,
  maxTags = 10,
  showSuggestions = true,
  getSuggestions, // 自定义获取建议的函数
  noteContent = '', // 笔记内容，用于插件上下文
  noteId = null, // 笔记ID，用于插件上下文
  contextType = 'note',
  compact = false,
  sx = {}
}: TagInputProps) => {
  const [inputValue, setInputValue] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [focused, setFocused] = useState(false);
  const [selectedSuggestionIndex, setSelectedSuggestionIndex] = useState(-1);
  const [executingExtension, setExecutingExtension] = useState(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const suggestionTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { extensions, executeExtension } = usePluginExtensions('tag-input', {
    currentTags: tags,
    noteContent,
    noteId,
    contextType
  });

  useEffect(() => {
    setTags(parseTags(value));
  }, [value]);

  const fetchSuggestions = async (query: string) => {
    if (!showSuggestions) return;
    try {
      let next: any = [];
      if (getSuggestions) {
        next = await getSuggestions(query);
      } else if (window.electronAPI?.tags) {
        if (!query || !query.trim()) {
          await window.electronAPI.tags.recalculateUsage();
        }
        const result = await window.electronAPI.tags.getSuggestions(query, 12);
        next = result;
      }
      setSuggestions(normalizeTagSuggestions(next).filter((s) => !tags.includes(s)));
      setSelectedSuggestionIndex(-1);
    } catch (error) {
      setSuggestions([]);
      setSelectedSuggestionIndex(-1);
      logger.warn('[TagInput] fetch suggestions failed', error?.message);
    }
  };

  const debouncedFetchSuggestions = (query: string) => {
    if (suggestionTimeoutRef.current) clearTimeout(suggestionTimeoutRef.current);
    suggestionTimeoutRef.current = setTimeout(() => fetchSuggestions(query), 250);
  };

  const addTags = (newTags: string[]) => {
    const validation = validateTags(newTags);
    const unique = [...new Set([...tags, ...validation.validTags])];
    if (unique.length > maxTags) return;
    setTags(unique);
    onChange?.(formatTags(unique));
  };

  const removeTag = (tagToRemove: string) => {
    const next = tags.filter((tag) => tag !== tagToRemove);
    setTags(next);
    onChange?.(formatTags(next));
  };

  const clearAllTags = () => {
    setTags([]);
    onChange?.('');
    inputRef.current?.focus();
  };

  const handleInputChange = (e) => {
    const newValue = e.target.value;
    if (newValue.includes(',')) {
      const parts = newValue.split(',').map((t) => t.trim()).filter(Boolean);
      if (parts.length > 0) addTags(parts);
      setInputValue('');
      return;
    }
    setInputValue(newValue);
    setSelectedSuggestionIndex(-1);
    if (newValue.trim()) debouncedFetchSuggestions(newValue.trim());
    else fetchSuggestions('');
  };

  const handleKeyDown = (e) => {
    if (isImeComposing(e)) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (selectedSuggestionIndex >= 0 && suggestions[selectedSuggestionIndex]) {
        addTags([suggestions[selectedSuggestionIndex]]);
      } else if (inputValue.trim()) {
        addTags([inputValue.trim()]);
      }
      setInputValue('');
      setSelectedSuggestionIndex(-1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedSuggestionIndex((prev) => (prev < suggestions.length - 1 ? prev + 1 : prev));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedSuggestionIndex((prev) => (prev > 0 ? prev - 1 : -1));
    } else if (e.key === 'Escape') {
      setSelectedSuggestionIndex(-1);
      inputRef.current?.blur();
    } else if (e.key === 'Backspace' && !inputValue && tags.length > 0) {
      removeTag(tags[tags.length - 1]);
    }
  };

  const handleFocus = () => {
    setFocused(true);
    if (showSuggestions && suggestions.length === 0) fetchSuggestions('');
  };

  const handleExtensionClick = async (extension) => {
    if (disabled || executingExtension) return;
    try {
      setExecutingExtension(extension.commandId);
      const result = await executeExtension(extension, { currentTags: tags, noteContent, noteId });
      if (result?.data?.allTags && Array.isArray(result.data.allTags)) {
        const merged = [...new Set([...tags, ...result.data.allTags])].slice(0, maxTags);
        setTags(merged);
        onChange?.(formatTags(merged));
      }
      if (result?.data?.applied && noteId) {
        window.dispatchEvent(new CustomEvent('plugin-note-updated', { detail: { noteId, result: result.data } }));
      }
    } catch (error) {
      logger.warn('[TagInput] extension failed', error?.message);
    } finally {
      setExecutingExtension(null);
    }
  };

  const atLimit = tags.length >= maxTags;
  const visibleSuggestions = suggestions.filter((s) => !tags.includes(s));

  return (
    <Box sx={{ position: 'relative', ...sx }}>
      {/* 标签字段：chip 自动换行 + 内联输入 */}
      <Box
        onClick={() => inputRef.current?.focus()}
        sx={(theme) => ({
          display: 'flex',
          flexWrap: compact ? 'nowrap' : 'wrap',
          overflowX: compact ? 'auto' : undefined,
          alignItems: 'center',
          gap: compact ? 1 : 0.6,
          minHeight: compact ? 34 : 42,
          px: 1,
          py: compact ? 0 : 0.6,
          borderRadius: '12px',
          cursor: disabled ? 'default' : 'text',
          border: compact ? 'none' : '1px solid',
          borderColor: focused
            ? theme.palette.primary.main
            : theme.palette.mode === 'dark'
              ? 'rgba(157,157,165, 0.22)'
              : 'rgba(157,157,165, 0.32)',
          bgcolor: compact ? 'transparent' : theme.custom?.surface?.control,
          transition: 'background-color 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease',
          boxShadow: !compact && focused ? `0 0 0 2px ${theme.palette.primary.main}1f` : 'none',
          '&:hover': {
            bgcolor: theme.custom?.surface?.controlHover || theme.palette.action.hover
          }
        })}
      >
        <TagIcon sx={{ fontSize: 18, color: 'action.active', ml: compact ? 0 : 0.25, flexShrink: 0 }} />

        {tags.map((tag) => {
          const color = getTagColor(tag);
          return (
            <Chip
              key={tag}
              label={tag}
              size="small"
              onDelete={disabled ? undefined : () => removeTag(tag)}
              sx={(theme) => {
                // 深色下白字压在亮色上看不清，改成浅底彩字
                const dark = theme.palette.mode === 'dark';
                const tone = dark ? chipColors(color, true) : { color: '#fff', backgroundColor: color };
                return {
                  height: 24,
                  borderRadius: '8px',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  ...tone,
                  '& .MuiChip-deleteIcon': {
                    color: dark ? tone.color : 'rgba(255,255,255,0.7)',
                    fontSize: 16,
                    '&:hover': { color: dark ? tone.color : '#fff' }
                  }
                };
              }}
            />
          );
        })}

        <InputBase
          inputRef={inputRef}
          value={inputValue}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onFocus={handleFocus}
          onBlur={() => setFocused(false)}
          disabled={disabled || atLimit}
          placeholder={tags.length === 0 ? placeholder : (atLimit ? '' : tr('继续添加…'))}
          sx={{
            flex: 1,
            minWidth: compact ? 32 : 80,
            fontSize: '0.8125rem',
            '& input': { p: compact ? 0 : 0.25 }
          }}
        />

        {extensions.map((extension) => {
          const isExecuting = executingExtension === extension.commandId;
          return (
            <Tooltip key={extension.commandId} title={extension.description || extension.title}>
              <span>
                <IconButton
                  size="small"
                  color="primary"
                  onClick={(e) => { e.stopPropagation(); handleExtensionClick(extension); }}
                  disabled={disabled || !!executingExtension}
                  sx={{ p: 0.4 }}
                >
                  {isExecuting ? <CircularProgress size={15} /> : <FlotaAIIcon sx={{ fontSize: 18 }} />}
                </IconButton>
              </span>
            </Tooltip>
          );
        })}

        {tags.length > 0 && !disabled && (
          <Tooltip title={tr('清空标签')}>
            <IconButton
              size="small"
              aria-label={tr('清空标签')}
              onClick={(e) => { e.stopPropagation(); clearAllTags(); }}
              sx={{ p: 0.4 }}
            >
              <ClearIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
        )}
      </Box>

      {/* 建议云：聚焦时常驻展示，点击即添加 */}
      {showSuggestions && focused && visibleSuggestions.length > 0 && !atLimit && (
        <Box sx={{ mt: 0.85, ...(compact ? { position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 2, p: 1, bgcolor: 'background.paper', boxShadow: 3, borderRadius: 2, maxHeight: 180, overflow: 'auto' } : {}) }}>
          <Typography sx={{ fontSize: 10.5, fontWeight: 700, color: 'text.disabled', letterSpacing: '0.05em', mb: 0.5 }}>{tr('建议标签')}</Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.6 }}>
            {visibleSuggestions.map((suggestion, index) => (
              <Chip
                key={suggestion}
                icon={<AddIcon sx={{ fontSize: 14 }} />}
                label={suggestion}
                size="small"
                variant="outlined"
                // 用 onMouseDown 抢在 input blur 前触发，避免点击丢失
                onMouseDown={(e) => { e.preventDefault(); addTags([suggestion]); }}
                sx={(theme) => ({
                  height: 26,
                  borderRadius: '8px',
                  fontSize: '0.75rem',
                  cursor: 'pointer',
                  borderStyle: 'dashed',
                  borderColor: index === selectedSuggestionIndex
                    ? theme.palette.primary.main
                    : 'divider',
                  color: 'text.secondary',
                  bgcolor: index === selectedSuggestionIndex
                    ? `${theme.palette.primary.main}14`
                    : 'transparent',
                  '& .MuiChip-icon': { color: theme.palette.primary.main, ml: 0.5 },
                  '&:hover': { borderColor: theme.palette.primary.main, color: 'text.primary' }
                })}
              />
            ))}
          </Box>
        </Box>
      )}
    </Box>
  );
};

export default TagInput;
