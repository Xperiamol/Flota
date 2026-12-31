const english = {
  '笔记': 'Notes', '待办': 'To-dos', '搜索': 'Search', '设置': 'Settings', '返回': 'Back', '完成': 'Done', '编辑': 'Edit', '更多': 'More', '关闭': 'Close',
  '密码': 'Password', '登录': 'Sign in', '连不上服务器': 'Can’t reach the server', '记录一个想法…': 'Capture a thought…', '添加一条待办…': 'Add a to-do…',
  '新建笔记': 'New note', '无标题': 'Untitled', '标题': 'Title', '写点什么…': 'Write something…', '标签，用逗号分开': 'Tags, separated by commas', '标签': 'Tags', '用逗号分开': 'Separated by commas',
  '置顶': 'Pin', '取消置顶': 'Unpin', '收藏': 'Favorite', '取消收藏': 'Remove favorite', '复制全文': 'Copy text', '已复制': 'Copied', '删除': 'Delete', '撤销': 'Undo',
  '笔记已删除': 'Note deleted', '待办已删除': 'To-do deleted', '画布': 'Canvas', '已锁定': 'Locked', '解锁': 'Unlock', '密码不对': 'Wrong password',
  '解锁需要通过 HTTPS 访问': 'Unlocking needs an HTTPS connection', '还没有笔记': 'No notes yet', '没有待办': 'Nothing to do', '没有找到': 'No results',
  '已逾期': 'Overdue', '今天': 'Today', '接下来': 'Upcoming', '没有日期': 'No date', '已完成': 'Completed', '明天': 'Tomorrow', '昨天': 'Yesterday',
  '重要且紧急': 'Important & urgent', '重要不紧急': 'Important', '紧急不重要': 'Urgent', '重要': 'Important', '紧急': 'Urgent',
  '日期': 'Date', '时间': 'Time', '备注': 'Notes', '主题': 'Theme', '跟随系统': 'System', '浅色': 'Light', '深色': 'Dark',
  '同步地址': 'Sync address', '用户名': 'Username', '同步目录': 'Sync folder', '添加到主屏幕': 'Add to Home Screen', '退出登录': 'Sign out', '离线': 'Offline', '待发送': 'Waiting to send',
  '还有修改没有发送，退出会丢失。仍要退出吗？': 'Some changes haven’t been sent and will be lost. Sign out anyway?',
  '（冲突副本）': ' (conflicted copy)', '这篇笔记在别处改过，你的修改已另存一份': 'This note changed elsewhere. Your version was saved as a copy.',
  '这篇笔记还没有下载到这台设备': 'This note isn’t on this device yet', '图片没有上传成功': 'The image couldn’t be uploaded', '有内容没有保存成功': 'Something couldn’t be saved',
  '粗体': 'Bold', '列表': 'List', '勾选': 'Checklist', '引用': 'Quote', '图片': 'Image', '置顶笔记': 'Pinned', '今天已完成': 'Done for today', '每天': 'Daily', '每周': 'Weekly', '每月': 'Monthly', '每年': 'Yearly', '重复': 'Repeats',
  '点按分享按钮，再选“添加到主屏幕”': 'Tap Share, then “Add to Home Screen”',
}
export const chinese = /^zh\b/i.test(navigator.language || '')
document.documentElement.lang = chinese ? 'zh-CN' : 'en'
export const t = text => (chinese ? text : english[text] || text)
export const locale = chinese ? 'zh-CN' : 'en-US'
