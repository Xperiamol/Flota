/**
 * 搜索API模块
 * 遵循SOLID原则中的单一职责原则，专门处理搜索相关的API调用
 * 遵循DRY原则，统一管理所有搜索API
 */

import { isTodoCompleted } from '../utils/todoDisplayUtils'

/**
 * 搜索待办事项
 * @param {string} query - 搜索查询字符串
 * @returns {Promise<Object>} 搜索结果
 */
export const searchTodosAPI = async (query) => {
  try {
    if (!window.electronAPI?.todos?.search) {
      throw new Error('Todos search API not available');
    }
    
    const result = await window.electronAPI.todos.search(query);
    
    if (result?.success) {
      // 标准化待办事项数据格式
      const normalizedTodos = (result.data || []).map(todo => ({
        ...todo,
        completed: isTodoCompleted(todo),
        title: todo.content,
        priority: getPriorityFromQuadrant(todo.is_important, todo.is_urgent)
      }));
      
      return {
        success: true,
        data: normalizedTodos
      };
    }
    
    return result;
  } catch (error) {
    console.error('Failed to search todos:', error);
    return {
      success: false,
      error: error.message
    };
  }
};

/**
 * 根据重要性和紧急性获取优先级
 * @param {boolean} isImportant - 是否重要
 * @param {boolean} isUrgent - 是否紧急
 * @returns {string} 优先级字符串
 */
const getPriorityFromQuadrant = (isImportant, isUrgent) => {
  if (isImportant && isUrgent) return 'high';
  if (isImportant && !isUrgent) return 'medium';
  if (!isImportant && isUrgent) return 'medium';
  return 'low';
};
