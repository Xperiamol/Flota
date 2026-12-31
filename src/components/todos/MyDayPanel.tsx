import { tr } from '../../utils/tr.ts'
import { useState, useEffect } from 'react';
import {
  Box,
  Typography
} from '@mui/material';
import { format, isToday } from 'date-fns';
import { dateLocale } from '../../utils/dateLocale'
import TodoList from './TodoList';
import { fetchTodos } from '../../api/todoAPI';
import { isTodoCompletedOnDate, isTodoInDateInstance } from '../../utils/todoDisplayUtils';
import { compactGlassPanelSx } from '../../styles/commonStyles';

interface MyDayPanelProps {
  selectedDate?: Date | null
  onTodoSelect?: (todo: any) => void
  refreshToken?: number
  onTodoUpdated?: (todo?: any) => void
  showCompleted?: boolean
  onMultiSelectChange?: (value: any) => void
  onMultiSelectRefChange?: (ref: any) => void
}

const MyDayPanel = ({
  selectedDate,
  onTodoSelect,
  refreshToken = 0,
  onTodoUpdated,
  showCompleted = false,
  onMultiSelectChange,
  onMultiSelectRefChange
}: MyDayPanelProps) => {
  const [todayTodos, setTodayTodos] = useState([]);
  const [stats, setStats] = useState({ total: 0, completed: 0 });

  // 获取指定日期的Todo
  const loadTodos = async (date = null) => {
    try {
      const allTodos = await fetchTodos({ includeCompleted: true });
      // 过滤出指定日期或今日的任务，使用与CalendarView相同的过滤逻辑
      const targetDate = date || new Date();

      const filteredTodos = allTodos.filter(todo => {
        return isTodoInDateInstance(todo, targetDate);
      });
      
      // 按优先级排序：重要且紧急 > 重要不紧急 > 不重要紧急 > 不重要不紧急
      const sortedTodos = filteredTodos.sort((a, b) => {
        const getPriority = (todo) => {
          if (todo.is_important && todo.is_urgent) return 4;
          if (todo.is_important) return 3;
          if (todo.is_urgent) return 2;
          return 1;
        };
        return getPriority(b) - getPriority(a);
      });
      
      // 计算统计信息
      const total = sortedTodos.length;
      const completed = sortedTodos.filter(todo => isTodoCompletedOnDate(todo, targetDate)).length;
      
      // 进度按当天全部待办算，列表再按「显示已完成」过滤
      setTodayTodos(showCompleted ? sortedTodos : sortedTodos.filter(todo => !isTodoCompletedOnDate(todo, targetDate)));
      setStats({ total, completed });
    } catch (error) {
      console.error('获取Todo失败:', error);
    }
  };

  useEffect(() => {
    loadTodos(selectedDate);
    
    // 每分钟刷新一次数据
    const interval = setInterval(() => loadTodos(selectedDate), 60000);
    
    return () => clearInterval(interval);
  }, [selectedDate, refreshToken, showCompleted]);

  const targetDate = selectedDate || new Date();
  const formattedDate = format(targetDate, tr('M月d日'), { locale: dateLocale });
  const dayName = isToday(targetDate) ? tr('今天') : format(targetDate, 'EEEE', { locale: dateLocale });

  return (
    <Box sx={(theme) => ({ ...compactGlassPanelSx(theme), p: 0 })}>
      {/* 头部信息 */}
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.75, px: 1.25, pt: 1.5, pb: 0.5, flexShrink: 0 }}>
        <Typography sx={{ fontSize: 15, fontWeight: 750, lineHeight: 1.3 }}>{formattedDate}</Typography>
        <Typography sx={{ flex: 1, fontSize: 13, color: 'text.secondary' }}>{dayName}</Typography>
        {stats.total > 0 && (
          <Typography sx={{ fontSize: 12, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{tr('已完成 {0}/{1}', stats.completed, stats.total)}</Typography>
        )}
      </Box>

      {/* 任务列表 */}
      <Box sx={{ flex: 1, overflow: 'hidden' }}>
        <TodoList
          externalTodos={todayTodos}
          isExternalData={true}
          showCompleted={showCompleted}
          onTodoSelect={onTodoSelect}
          viewMode="list"
          sortBy="createdAt"
          onTodoUpdated={onTodoUpdated}
          onMultiSelectChange={onMultiSelectChange}
          onMultiSelectRefChange={onMultiSelectRefChange}
          dragSourceDate={targetDate}
        />
      </Box>
    </Box>
  );
};

export default MyDayPanel;
