import React from 'react';
import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import TagFilter from './TagFilter';
import PriorityFilter from './PriorityFilter';

/**
 * 筛选容器组件
 * 浮窗内的多分组筛选承载（标签 / 优先级 / 通过 extraGroups 注入的自定义分组）。
 */
interface FilterContainerProps {
  showTagFilter?: boolean;
  showPriorityFilter?: boolean;
  selectedTags?: string[];
  onTagsChange?: (tags: string[]) => void;
  showDeleted?: boolean;
  isTodoFilter?: boolean;
  selectedPriorities?: string[];
  onPrioritiesChange?: (priorities: string[]) => void;
  extraGroups?: ReactNode[];
  sx?: object;
}

const FilterContainer = ({
  showTagFilter = false,
  showPriorityFilter = false,

  selectedTags = [],
  onTagsChange,
  showDeleted = false,
  isTodoFilter = false,

  selectedPriorities = [],
  onPrioritiesChange,

  // 额外的筛选分组（已是 React 节点；按数组顺序在标签/优先级之后渲染）
  extraGroups = [],

  sx = {}
}: FilterContainerProps) => {
  const groups = [];
  if (showTagFilter) {
    groups.push(
      <TagFilter
        key="tag"
        selectedTags={selectedTags}
        onTagsChange={onTagsChange}
        showDeleted={showDeleted}
        isTodoFilter={isTodoFilter}
      />
    );
  }
  if (showPriorityFilter) {
    groups.push(
      <PriorityFilter
        key="priority"
        selectedPriorities={selectedPriorities}
        onPrioritiesChange={onPrioritiesChange}
      />
    );
  }

  for (const node of extraGroups) {
    if (node) groups.push(node);
  }

  if (groups.length === 0) return null;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, ...sx }}>
      {groups}
    </Box>
  );
};

export default FilterContainer;

