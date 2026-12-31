import { tr } from '../../utils/tr.ts'
import { forwardRef } from 'react';
import type { MouseEventHandler } from 'react';
import { IconButton, Tooltip, Badge, alpha } from '@mui/material';
import { FilterList as FilterIcon } from '../common/AppIcons';
interface SortFilterButtonProps {
  filtersVisible?: boolean
  onToggle?: MouseEventHandler<HTMLButtonElement>
  active?: boolean
}

const SortFilterButton = forwardRef<HTMLSpanElement, SortFilterButtonProps>(function SortFilterButton(
  { filtersVisible, onToggle, active = false },
  ref
) {
  return (
    <Tooltip
      title={filtersVisible ? '' : tr('排序和筛选')}
      slotProps={{ transition: { timeout: filtersVisible ? 0 : undefined } }}
    >
      <Badge
        ref={ref}
        color="primary"
        variant="dot"
        invisible={!active}
        overlap="circular"
        sx={{ '& .MuiBadge-dot': { minWidth: 6, height: 6 } }}
      >
        <IconButton
          size="small"
          onClick={onToggle}
          aria-label={tr('排序和筛选')}
          aria-haspopup="dialog"
          aria-expanded={filtersVisible}
          sx={(theme) => ({
            color: filtersVisible || active ? 'primary.main' : 'text.secondary',
            backgroundColor: filtersVisible ? alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.22 : 0.12) : 'transparent',
            transition: 'color 0.2s ease, background-color 0.2s ease',
            '&:hover': {
              color: filtersVisible || active ? 'primary.main' : 'text.primary',
              backgroundColor: filtersVisible ? alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.3 : 0.18) : 'action.hover'
            }
          })}
        >
          <FilterIcon />
        </IconButton>
      </Badge>
    </Tooltip>
  );
});

export default SortFilterButton;
