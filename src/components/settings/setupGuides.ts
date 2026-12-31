import { tr } from '../../utils/tr.ts'

export interface SetupGuideContent {
  steps: Array<{ title: string; hint?: string; link?: { label: string; url: string } }>
  /** 照着做仍不成功时，最常见的情况和处理办法 */
  issues?: Array<{ when: string; fix: string }>
}

// 地址和按钮名都按服务商官方文档核对过（2027-01-01）。对方改版后在这里更新，手机端对应 SetupGuides.kt。

const keyIssues = () => [
  { when: tr('提示 401 或密钥无效'), fix: tr('重新复制一次，前后不要带空格') },
  { when: tr('提示余额不足'), fix: tr('在服务商后台充值，几分钟后再试') },
]

export const aiGuide = (provider: string): SetupGuideContent | null => {
  switch (provider) {
    case 'deepseek': return {
      steps: [
        { title: tr('注册并充值'), hint: tr('按用量从余额扣费，可以先充最小金额试用。'), link: { label: tr('打开 DeepSeek 开放平台'), url: 'https://platform.deepseek.com' } },
        { title: tr('创建 API Key 并复制'), hint: tr('完整密钥只在创建时显示一次。'), link: { label: tr('打开密钥页'), url: 'https://platform.deepseek.com/api_keys' } },
        { title: tr('粘贴到下方，点「测试连接」') },
      ],
      issues: keyIssues(),
    }
    case 'qwen': return {
      steps: [
        { title: tr('登录阿里云百炼'), hint: tr('首次使用按页面提示开通服务。'), link: { label: tr('打开百炼控制台'), url: 'https://bailian.console.aliyun.com/' } },
        { title: tr('在华北 2（北京）创建 API Key'), hint: tr('各地域的密钥不通用，Flota 连的是北京。创建后立即复制。'), link: { label: tr('打开密钥页'), url: 'https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key' } },
        { title: tr('粘贴到下方，点「测试连接」') },
      ],
      issues: keyIssues(),
    }
    case 'openai': return {
      steps: [
        { title: tr('登录 OpenAI 平台并充值'), hint: tr('API 单独计费，ChatGPT 会员不包含这部分额度。'), link: { label: tr('打开账单页'), url: 'https://platform.openai.com/settings/organization/billing' } },
        { title: tr('创建 API Key 并复制'), hint: tr('完整密钥只在创建时显示一次。'), link: { label: tr('打开密钥页'), url: 'https://platform.openai.com/api-keys' } },
        { title: tr('粘贴到下方，点「测试连接」') },
      ],
      issues: [...keyIssues(), { when: tr('一直连不上'), fix: tr('确认当前网络能访问 OpenAI，或在「网络代理」里设置代理') }],
    }
    case 'anthropic': return {
      steps: [
        { title: tr('登录 Claude 平台并充值'), hint: tr('API 单独计费，Claude 会员不包含这部分额度。'), link: { label: tr('打开 Claude 平台'), url: 'https://platform.claude.com' } },
        { title: tr('创建 API Key 并复制'), hint: tr('完整密钥只在创建时显示一次。'), link: { label: tr('打开密钥页'), url: 'https://platform.claude.com/settings/keys' } },
        { title: tr('粘贴到下方，点「测试连接」') },
      ],
      issues: [...keyIssues(), { when: tr('一直连不上'), fix: tr('确认当前网络能访问 Claude，或在「网络代理」里设置代理') }],
    }
    case 'custom': return {
      steps: [
        { title: tr('准备接口地址、密钥和模型名'), hint: tr('在服务商的接入文档里找。中转站、本地模型都可以。') },
        { title: tr('选择接口格式'), hint: tr('大多数服务选 OpenAI 格式，地址通常以 /v1 结尾。') },
        { title: tr('填好三项，点「测试连接」'), hint: tr('模型名要和服务商写的完全一致。') },
      ],
      issues: [
        { when: tr('用本机的 Ollama'), fix: tr('地址填 http://127.0.0.1:11434/v1，密钥随便填几个字符') },
        { when: tr('提示 404 或模型不存在'), fix: tr('检查地址有没有漏掉 /v1，以及模型名的大小写') },
      ],
    }
    default: return null
  }
}

export const webSearchGuide = (provider: string): SetupGuideContent | null => {
  switch (provider) {
    case 'feedcoop': return {
      steps: [
        { title: tr('登录火山引擎，打开豆包搜索'), hint: tr('以前叫「联网搜索」。每个账号每月有 500 次免费额度。') },
        { title: tr('在 API Key 管理里创建密钥并复制'), link: { label: tr('打开密钥页'), url: 'https://console.volcengine.com/search-infinity/api-key?tab=post_paid' } },
        { title: tr('粘贴到下方，点「测试联网搜索」') },
      ],
      issues: [{ when: tr('提示密钥无效'), fix: tr('火山方舟的密钥在这里不能用，要用豆包搜索里创建的') }],
    }
    case 'deepseek': return {
      steps: [
        { title: tr('准备 DeepSeek 的 API Key'), hint: tr('和 AI 模型用同一个密钥就行，按次从余额扣费。'), link: { label: tr('打开密钥页'), url: 'https://platform.deepseek.com/api_keys' } },
        { title: tr('粘贴到下方，点「测试联网搜索」') },
      ],
      issues: keyIssues(),
    }
    default: return null
  }
}

export const nutstoreGuide = (): SetupGuideContent => ({
  steps: [
    { title: tr('登录坚果云网页版'), link: { label: tr('打开坚果云'), url: 'https://www.jianguoyun.com/' } },
    { title: tr('点右上角账户名，进入「账户信息 → 安全选项」') },
    { title: tr('在「第三方应用管理」里添加应用密码'), hint: tr('名称填 Flota，点「生成密码」后复制。') },
    { title: tr('账号填坚果云的登录邮箱，密码填刚才的应用密码') },
  ],
  issues: [
    { when: tr('提示账号或密码不正确'), fix: tr('这里要填应用密码，坚果云的登录密码连不上') },
    { when: tr('同步一阵后提示请求太多'), fix: tr('免费版每 30 分钟限 600 次请求，过半小时会恢复') },
  ],
})

export const volcSpeechGuide = (): SetupGuideContent => ({
  steps: [
    { title: tr('登录火山引擎的豆包语音控制台'), link: { label: tr('打开控制台'), url: 'https://console.volcengine.com/speech/app' } },
    { title: tr('创建应用，开通「一句话识别」') },
    { title: tr('复制 App ID、Access Token 和 Cluster ID'), hint: tr('开通后，Cluster ID 会显示在这项服务的页面里。') },
    { title: tr('填到下方，点「测试连接」') },
  ],
  issues: [{ when: tr('连接成功但识别失败'), fix: tr('检查 Cluster ID 是不是「一句话识别」这项服务的') }],
})

export const calDavGuide = (): SetupGuideContent => ({
  steps: [
    { title: tr('选一个支持待办的日历服务'), hint: tr('比如 Nextcloud、群晖 Calendar、Radicale。iCloud 和 Google 日历不接收第三方写入的待办。') },
    { title: tr('找到它的 CalDAV 地址'), hint: tr('Nextcloud 是「https://你的域名/remote.php/dav」，其他服务看各自的帮助。') },
    { title: tr('填写用户名和密码，点「测试连接」'), hint: tr('开了两步验证的账号，要先在服务里生成应用专用密码。') },
    { title: tr('在列出的日历里选一个') },
  ],
  issues: [{ when: tr('连接成功但同步失败'), fix: tr('换一个支持待办（VTODO）的日历再试') }],
})

export const mcpGuide = (): SetupGuideContent => ({
  steps: [
    { title: tr('点下方的「复制配置」') },
    { title: tr('打开客户端的 MCP 配置文件'), hint: tr('Claude Desktop 在「设置 → 开发者 → 编辑配置」。') },
    { title: tr('粘贴并保存'), hint: tr('文件里已经有 mcpServers 时，只把 flota 这一段加进去。') },
    { title: tr('完全退出客户端，再重新打开') },
  ],
  issues: [{ when: tr('看不到 Flota 的工具'), fix: tr('多半是客户端还在后台运行，从菜单栏或托盘退出后再开') }],
})
