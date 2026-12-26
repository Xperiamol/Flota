/**
 * 二级侧栏顶部的搜索框：笔记、待办、回收站共用。
 * 高 32、离面板顶 8，与右侧编辑器 48 高的标题栏落在同一条中线上。
 */
export const LIST_SEARCH_TOP = 1

export const listSearchFieldSx = {
  '& .MuiOutlinedInput-root': { height: 32, borderRadius: 1, fontSize: '0.8125rem', paddingLeft: '8px', paddingRight: '4px' },
  '& .MuiOutlinedInput-input': { padding: '4px' },
  '& .MuiInputAdornment-root': { marginRight: '4px' },
  '& .MuiSvgIcon-root': { fontSize: 18 },
}
