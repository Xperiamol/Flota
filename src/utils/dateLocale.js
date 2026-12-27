import { zhCN } from 'date-fns/locale/zh-CN'
import { enUS } from 'date-fns/locale/en-US'
import { uiLanguage } from './tr.mjs'

export const dateLocale = uiLanguage === 'zh-CN' ? zhCN : enUS
