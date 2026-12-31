/**
 * 拖拽管理器 - 通用拖拽功能实现
 * 遵循SOLID和DRY原则，避免重复代码
 */
import logger from './logger';

export interface DragPoint { x: number; y: number }
export type BoundaryPosition = 'top' | 'bottom' | 'left' | 'right'
export interface DragHoverTarget { quadrant: string | null; calendarDay: string | null }
/** startDrag 只用到的事件字段，原生与 React 鼠标事件都满足 */
export interface DragStartEvent {
  target: EventTarget | null
  currentTarget: EventTarget | null
  clientX: number
  clientY: number
  preventDefault(): void
}
// item 是笔记或待办，由 itemType 区分
export interface DragStartData {
  item: any
  itemType: string
  startPosition: DragPoint
  sourceElement: HTMLElement | null
  sourceRect: DOMRect | null
}
export interface DragMoveData {
  item: any
  itemType: string
  currentPosition: DragPoint
  deltaX: number
  deltaY: number
  distance: number
}
export interface DragEndData {
  item: any
  itemType: string
  endPosition: DragPoint
  shouldCreateWindow: boolean
  quadrant: string | null
  calendarDay: string | null
}
export interface CreateWindowData { item: any; itemType: string; endPosition: DragPoint }
export interface DragBoundaryData {
  isNearBoundary: boolean
  boundaryPosition: BoundaryPosition | null
  currentPosition: DragPoint
}
export interface DragCallbacks {
  onDragStart?: ((data: DragStartData) => void) | null
  onDragMove?: ((data: DragMoveData) => void) | null
  onDragEnd?: ((data: DragEndData) => void) | null
  onCreateWindow?: ((data: CreateWindowData) => void) | null
  onHoverTargetChange?: ((target: DragHoverTarget | null) => void) | null
  onBoundaryCheck?: ((data: DragBoundaryData) => void) | null
}
export interface DragOptions extends DragCallbacks {
  dragThreshold?: number
  windowBoundaryThreshold?: number
}
export interface DragState {
  isDragging: boolean
  draggedItem: any
  draggedItemType: string | null
  startPosition: DragPoint
  currentPosition: DragPoint
  dragThreshold: number
  windowBoundaryThreshold: number
  sourceElement?: HTMLElement | null
  sourceRect?: DOMRect | null
}

class DragManager {
  declare dragState: DragState
  declare callbacks: DragCallbacks
  declare boundHandlers: {
    handleMouseMove: (event: MouseEvent) => void
    handleMouseUp: (event: MouseEvent) => void
  }
  declare lastBoundaryState: { isNearBoundary: boolean; boundaryPosition: BoundaryPosition | null }
  declare boundaryCheckThrottle: ReturnType<typeof setTimeout> | null
  declare activeQuadrantElement: Element | null
  declare quadrantFrame: number | null
  declare pendingQuadrantPoint: DragPoint | null

  constructor() {
    this.dragState = {
      isDragging: false,
      draggedItem: null,
      draggedItemType: null,
      startPosition: { x: 0, y: 0 },
      currentPosition: { x: 0, y: 0 },
      dragThreshold: 10, // 拖拽阈值，超过此距离才开始拖拽
      windowBoundaryThreshold: 50 // 窗口边界阈值，拖拽到边界附近时触发独立窗口
    };

    this.callbacks = {
      onDragStart: null,
      onDragMove: null,
      onDragEnd: null,
      onCreateWindow: null
    };

    this.boundHandlers = {
      handleMouseMove: this.handleMouseMove.bind(this),
      handleMouseUp: this.handleMouseUp.bind(this)
    };

    // 添加防抖相关属性
    this.lastBoundaryState = {
      isNearBoundary: false,
      boundaryPosition: null
    };
    this.boundaryCheckThrottle = null;
    this.activeQuadrantElement = null;
    this.quadrantFrame = null;
    this.pendingQuadrantPoint = null;
  }

  /**
   * 配置拖拽管理器
   * @param {Object} options 配置选项
   * @param {Function} options.onDragStart 拖拽开始回调
   * @param {Function} options.onDragMove 拖拽移动回调
   * @param {Function} options.onDragEnd 拖拽结束回调
   * @param {Function} options.onCreateWindow 创建独立窗口回调
   * @param {number} options.dragThreshold 拖拽阈值
   * @param {number} options.windowBoundaryThreshold 窗口边界阈值
   */
  configure(options: DragOptions = {}) {
    this.callbacks = {
      ...this.callbacks,
      ...options
    };

    if (options.dragThreshold !== undefined) {
      this.dragState.dragThreshold = options.dragThreshold;
    }

    if (options.windowBoundaryThreshold !== undefined) {
      this.dragState.windowBoundaryThreshold = options.windowBoundaryThreshold;
    }
  }

  /**
   * 开始拖拽
   * @param {MouseEvent} event 鼠标事件
   * @param {Object} item 被拖拽的项目
   * @param {string} itemType 项目类型 ('note' | 'todo')
   * @param {Element} [sourceElement] 被拖的那一行；不传时取事件所在行
   */
  startDrag(event: DragStartEvent, item: any, itemType: string, sourceElement?: HTMLElement | null) {
    if (this.dragState.isDragging) {
      return;
    }

    // 记下源行及其位置：预览从这一行“拿起来”，取消时飞回这里
    const source = sourceElement || (event.target as Element | null)?.closest?.<HTMLElement>('[data-todo-id]') || (event.currentTarget as HTMLElement | null) || null;
    this.dragState.sourceElement = source;
    this.dragState.sourceRect = source?.getBoundingClientRect?.() || null;
    this.dragState.draggedItem = item;
    this.dragState.draggedItemType = itemType;
    this.dragState.startPosition = {
      x: event.clientX,
      y: event.clientY
    };
    this.dragState.currentPosition = {
      x: event.clientX,
      y: event.clientY
    };

    // 添加全局事件监听器
    document.addEventListener('mousemove', this.boundHandlers.handleMouseMove);
    document.addEventListener('mouseup', this.boundHandlers.handleMouseUp);

    // 阻止默认行为
    event.preventDefault();
  }

  /**
   * 处理鼠标移动
   * @param {MouseEvent} event 鼠标事件
   */
  handleMouseMove(event: MouseEvent) {
    if (!this.dragState.draggedItem) {
      return;
    }

    this.dragState.currentPosition = {
      x: event.clientX,
      y: event.clientY
    };

    const deltaX = event.clientX - this.dragState.startPosition.x;
    const deltaY = event.clientY - this.dragState.startPosition.y;
    const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);

    // 检查是否超过拖拽阈值
    if (!this.dragState.isDragging && distance > this.dragState.dragThreshold) {
      this.dragState.isDragging = true;

      // 触发拖拽开始回调
      if (this.callbacks.onDragStart) {
        this.callbacks.onDragStart({
          item: this.dragState.draggedItem,
          itemType: this.dragState.draggedItemType,
          startPosition: this.dragState.startPosition,
          sourceElement: this.dragState.sourceElement,
          sourceRect: this.dragState.sourceRect
        });
      }
    }

    // 如果正在拖拽，触发移动回调
    if (this.dragState.isDragging) {
      this.updateQuadrantFeedback(event);
      if (this.callbacks.onDragMove) {
        this.callbacks.onDragMove({
          item: this.dragState.draggedItem,
          itemType: this.dragState.draggedItemType,
          currentPosition: this.dragState.currentPosition,
          deltaX,
          deltaY,
          distance
        });
      }

      // 检查是否接近窗口边界
      this.checkWindowBoundary(event);
    }
  }

  // 同时命中"四象限格子"与"日历日期格"两类落点，二者共用同一套高亮属性。
  // 后者让列表里的待办（如「我的一天」面板）可以直接拖到日历上改期，
  // 不必和日历格子本身的原生 HTML5 拖拽（日历内部互拖）走同一套实现。
  updateQuadrantFeedback(event: MouseEvent) {
    this.pendingQuadrantPoint = { x: event.clientX, y: event.clientY };
    if (this.quadrantFrame) return;
    this.quadrantFrame = requestAnimationFrame(() => {
      this.quadrantFrame = null;
      const point = this.pendingQuadrantPoint;
      const next = this.dragState.draggedItemType === 'todo' && point
        ? document.elementFromPoint(point.x, point.y)?.closest?.<HTMLElement>('[data-todo-quadrant], [data-calendar-day]') || null
        : null;
      if (next === this.activeQuadrantElement) return;
      this.activeQuadrantElement?.removeAttribute('data-global-drag-over');
      next?.setAttribute('data-global-drag-over', 'true');
      this.activeQuadrantElement = next;

      // 悬停目标变化时通知外部（拖拽提示气泡据此动态更新文案，而不是全程显示同一句话）
      if (this.callbacks.onHoverTargetChange) {
        this.callbacks.onHoverTargetChange(next ? {
          quadrant: next.dataset?.todoQuadrant || null,
          calendarDay: next.dataset?.calendarDay || null,
        } : null);
      }
    });
  }

  /**
   * 处理鼠标释放
   * @param {MouseEvent} event 鼠标事件
   */
  handleMouseUp(event: MouseEvent) {
    const wasDragging = this.dragState.isDragging;
    const draggedItem = this.dragState.draggedItem;
    const draggedItemType = this.dragState.draggedItemType;
    const dropTarget = document.elementFromPoint(event.clientX, event.clientY);
    const quadrant = dropTarget?.closest?.<HTMLElement>('[data-todo-quadrant]')?.dataset?.todoQuadrant || null;
    const calendarDay = dropTarget?.closest?.<HTMLElement>('[data-calendar-day]')?.dataset?.calendarDay || null;

    // 检查是否在窗口边界释放（落在日历日期格上时优先按"改期"处理，不弹出独立窗口）
    const shouldCreateWindow = wasDragging && !calendarDay && this.isNearWindowBoundary(event);

    // 清理拖拽状态
    this.cleanup();

    // 触发拖拽结束回调
    if (wasDragging && this.callbacks.onDragEnd) {
      this.callbacks.onDragEnd({
        item: draggedItem,
        itemType: draggedItemType,
        endPosition: { x: event.clientX, y: event.clientY },
        shouldCreateWindow,
        quadrant,
        calendarDay
      });
    }

    // 如果需要创建独立窗口
    if (shouldCreateWindow && this.callbacks.onCreateWindow) {
      this.callbacks.onCreateWindow({
        item: draggedItem,
        itemType: draggedItemType,
        // 传递结束位置用于窗口定位
        endPosition: { x: event.screenX, y: event.screenY }
      });
    }
  }

  /**
   * 检查窗口边界
   * @param {MouseEvent} event 鼠标事件
   */
  checkWindowBoundary(event: MouseEvent) {
    const isNearBoundary = this.isNearWindowBoundary(event);
    const boundaryPosition = this.getBoundaryPosition(event);

    // 更新光标样式
    if (isNearBoundary) {
      document.body.style.cursor = 'copy';
    } else {
      document.body.style.cursor = 'grabbing';
    }

    // 只有当边界状态发生变化时才触发回调，避免频繁更新
    const stateChanged =
      this.lastBoundaryState.isNearBoundary !== isNearBoundary ||
      this.lastBoundaryState.boundaryPosition !== boundaryPosition;

    if (stateChanged) {
      // 清除之前的节流
      if (this.boundaryCheckThrottle) {
        clearTimeout(this.boundaryCheckThrottle);
      }

      // 使用节流来减少频繁调用
      this.boundaryCheckThrottle = setTimeout(() => {
        if (this.callbacks.onBoundaryCheck) {
          this.callbacks.onBoundaryCheck({
            isNearBoundary,
            boundaryPosition,
            currentPosition: this.dragState.currentPosition
          });
        }
        this.boundaryCheckThrottle = null;
      }, 16); // 约60fps的更新频率

      // 更新最后的边界状态
      this.lastBoundaryState = {
        isNearBoundary,
        boundaryPosition
      };
    }
  }

  /**
   * 检查是否接近窗口边界
   * @param {MouseEvent} event 鼠标事件
   * @returns {boolean} 是否接近边界
   */
  isNearWindowBoundary(event: MouseEvent) {
    const threshold = this.dragState.windowBoundaryThreshold;
    const { clientX, clientY } = event;
    const { innerWidth, innerHeight } = window;

    return (
      clientX < threshold || // 左边界
      clientX > innerWidth - threshold || // 右边界
      clientY < threshold || // 上边界
      clientY > innerHeight - threshold // 下边界
    );
  }

  /**
   * 获取边界位置
   * @param {MouseEvent} event 鼠标事件
   * @returns {string|null} 边界位置 ('top', 'bottom', 'left', 'right')
   */
  getBoundaryPosition(event: MouseEvent): BoundaryPosition | null {
    const threshold = this.dragState.windowBoundaryThreshold;
    const { clientX, clientY } = event;
    const { innerWidth, innerHeight } = window;

    if (clientY < threshold) return 'top';
    if (clientY > innerHeight - threshold) return 'bottom';
    if (clientX < threshold) return 'left';
    if (clientX > innerWidth - threshold) return 'right';

    return null;
  }

  /**
   * 清理拖拽状态
   */
  cleanup() {
    // 移除事件监听器
    document.removeEventListener('mousemove', this.boundHandlers.handleMouseMove);
    document.removeEventListener('mouseup', this.boundHandlers.handleMouseUp);

    // 清理节流定时器
    if (this.boundaryCheckThrottle) {
      clearTimeout(this.boundaryCheckThrottle);
      this.boundaryCheckThrottle = null;
    }
    const hadHoverTarget = Boolean(this.activeQuadrantElement);
    this.activeQuadrantElement?.removeAttribute('data-global-drag-over');
    this.activeQuadrantElement = null;
    if (this.quadrantFrame) cancelAnimationFrame(this.quadrantFrame);
    this.quadrantFrame = null;
    this.pendingQuadrantPoint = null;
    if (hadHoverTarget && this.callbacks.onHoverTargetChange) {
      this.callbacks.onHoverTargetChange(null);
    }

    // 重置状态
    this.dragState.isDragging = false;
    this.dragState.draggedItem = null;
    this.dragState.draggedItemType = null;
    this.dragState.sourceElement = null;
    this.dragState.sourceRect = null;

    // 重置边界状态
    this.lastBoundaryState = {
      isNearBoundary: false,
      boundaryPosition: null
    };

    // 重置光标
    document.body.style.cursor = '';
  }

  /**
   * 强制停止拖拽
   */
  stopDrag() {
    this.cleanup();
  }

  /**
   * 获取当前拖拽状态
   * @returns {Object} 拖拽状态
   */
  getDragState() {
    return { ...this.dragState };
  }

  /**
   * 检查是否正在拖拽
   * @returns {boolean} 是否正在拖拽
   */
  isDragging() {
    return this.dragState.isDragging;
  }
}

// 创建单例实例
const dragManager = new DragManager();

export default dragManager;

/**
 * 创建拖拽处理器的工厂函数
 * @param {string} itemType 项目类型
 * @param {Function} createWindowCallback 创建窗口的回调函数
 * @returns {Object} 拖拽处理器对象
 */
export function createDragHandler(itemType: string, createWindowCallback: (item: any) => unknown) {
  return {
    /**
     * 处理拖拽开始
     * @param {MouseEvent} event 鼠标事件
     * @param {Object} item 被拖拽的项目
     */
    handleDragStart: (event: DragStartEvent, item: any) => {
      dragManager.configure({
        onDragStart: (dragData) => {
          logger.log(`开始拖拽${itemType}:`, dragData.item);
        },
        onDragMove: (dragData) => {
          // 可以在这里添加拖拽过程中的视觉反馈
        },
        onDragEnd: (dragData) => {
          logger.log(`拖拽${itemType}结束:`, dragData);
        },
        onCreateWindow: async (dragData) => {
          try {
            await createWindowCallback(dragData.item);
            logger.log(`创建${itemType}独立窗口成功`);
          } catch (error) {
            console.error(`创建${itemType}独立窗口失败:`, error);
          }
        }
      });

      dragManager.startDrag(event, item, itemType);
    },

    /**
     * 停止拖拽
     */
    stopDrag: () => {
      dragManager.stopDrag();
    },

    /**
     * 获取拖拽状态
     */
    getDragState: () => {
      return dragManager.getDragState();
    }
  };
}
