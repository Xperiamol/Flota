/**
 * 长期记忆上下文：按场景从 mem0 召回相关 memories，注入到 contextPackage。
 * 把 mem0.search 的调用统一收到后端，避免前端各入口各搜各的。
 */

// 场景 → 优先召回的记忆层 + 检索条数
// 目标：只按需召回稳定的 profile/semantic，不自动召回 episodic；笔记 / 待办索引（artifact）
// 不进对话——当前笔记和相关笔记由 contextPackage 另外注入，旧任务也不该污染当前回答
import noteContextModule = require('./noteContext')
const { filterNoteContext } = noteContextModule;
import constantsModule = require('./constants')
const { PROFILE_INJECT_LIMIT } = constantsModule;
const MEMORY_QUERY_RE = /记忆|偏好|习惯|记得|上次|之前|我的背景|remember|my preferences|last time/i;

const SCENE_LAYER_STRATEGY = {
  chat_panel: { layers: ['profile', 'semantic'], limit: 5 },
  floating_panel: { layers: ['profile', 'semantic'], limit: 4 },
  selection_panel: { layers: ['profile', 'semantic'], limit: 3 },
  whiteboard: { layers: ['semantic', 'artifact'], limit: 3 },
};

const DEFAULT_STRATEGY = SCENE_LAYER_STRATEGY.chat_panel;

const buildMemoryQuery = (query, currentNote) => {
  const parts = [String(query || '').trim()];
  if (currentNote?.title) parts.push(currentNote.title);
  if (currentNote?.tags) parts.push(String(currentNote.tags));
  return parts.filter(Boolean).join(' ').slice(0, 320);
};

/**
 * 按场景检索 memories，按 layer 在查询里过滤。
 */
const fetchMemoriesByScene = async (mem0Service, { query, scene, currentNote }) => {
  if (!mem0Service?.isAvailable?.()) return [];
  const strategy = SCENE_LAYER_STRATEGY[scene] || DEFAULT_STRATEGY;
  const memQuery = buildMemoryQuery(query, currentNote);
  if (!memQuery || (!currentNote && Array.from(memQuery).length < 4)) return [];
  const strict = !currentNote && !MEMORY_QUERY_RE.test(memQuery);
  try {
    return await mem0Service.searchMemories('current_user', memQuery, {
      limit: strict ? 3 : strategy.limit,
      ...(strict ? { threshold: 0.45 } : {}),
      layers: strategy.layers,
      maxTokens: 1200,
    }) || [];
  } catch (_) {
    return [];
  }
};

/**
 * 把 memories 写回 contextPackage（覆盖前端可能注入的同名字段，
 * 后端是 memories 唯一来源）。
 */
const enrichContextPackageWithMemories = async (contextPackage, mem0Service, { query, scene }) => {
  const pkg = filterNoteContext(contextPackage) || {};
  delete pkg.memories;
  const memories = await fetchMemoriesByScene(mem0Service, {
    query,
    scene,
    currentNote: pkg.currentNote,
  });
  if (memories.length > 0) {
    let profiles = [];
    try {
      profiles = await mem0Service.getProfileMemories?.('current_user', PROFILE_INJECT_LIMIT) || [];
    } catch (_) {
      // 系统提示词也允许在读取偏好失败时继续生成。
    }
    const injected = new Set(profiles.slice(0, PROFILE_INJECT_LIMIT).map(({ content }) => content));
    const unique = memories.filter(({ content }) => !injected.has(content));
    if (unique.length > 0) pkg.memories = unique;
  }
  return pkg;
};

export = {
  SCENE_LAYER_STRATEGY,
  enrichContextPackageWithMemories,
};
