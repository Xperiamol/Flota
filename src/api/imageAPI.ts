import { tr } from '../utils/tr.ts'
import { imageUploadName } from '../utils/editorImageSource'
import { isWeb } from '../utils/isWeb'
import { pickFiles } from '../utils/pickFiles'

const callImageAPI = async (method: string, args: unknown[], errorMessage: string): Promise<any> => {
  try {
    const result = await window.electronAPI.images[method](...args)
    if (!result.success) throw new Error(result.error)
    return result.data
  } catch (error) {
    console.error(`${errorMessage}:`, error)
    throw error
  }
}

// 图片处理相关API
export const imageAPI = {
  saveFromBuffer: (buffer: Uint8Array | ArrayBuffer, fileName: string) => callImageAPI('saveFromBuffer', [buffer, fileName], tr('保存图片失败')),
  saveFromPath: (sourcePath: string, fileName: string) => callImageAPI('saveFromPath', [sourcePath, fileName], tr('保存图片失败')),
  async selectFile() {
    if (!isWeb) return callImageAPI('selectFile', [], tr('选择图片失败'))
    const [file] = await pickFiles({ accept: 'image/*' })
    if (!file) throw new Error(tr('用户取消选择'))
    return { imagePath: await this.saveFromBuffer(new Uint8Array(await file.arrayBuffer()), file.name), fileName: file.name }
  },
  getPath: (relativePath: string) => callImageAPI('getPath', [relativePath], tr('获取图片路径失败')),
  getBase64: (relativePath: string) => callImageAPI('getBase64', [relativePath], tr('获取图片base64失败')),
  delete: (relativePath: string) => callImageAPI('delete', [relativePath], tr('删除图片失败')),

  // 从粘贴板保存图片
  async saveFromClipboard() {
    return new Promise((resolve, reject) => {
      // 监听粘贴事件
      const handlePaste = async (e: ClipboardEvent) => {
        const items = e.clipboardData?.items
        if (!items) {
          reject(new Error(tr('没有找到剪贴板数据')))
          return
        }

        for (let i = 0; i < items.length; i++) {
          const item = items[i]
          if (item.type.indexOf('image') !== -1) {
            const blob = item.getAsFile()
            if (blob) {
              try {
                const arrayBuffer = await blob.arrayBuffer()
                const buffer = new Uint8Array(arrayBuffer)
                const fileName = imageUploadName(blob, 'clipboard')
                const imagePath = await this.saveFromBuffer(buffer, fileName)
                resolve({ imagePath, fileName })
                return
              } catch (error) {
                reject(error)
                return
              }
            }
          }
        }
        reject(new Error(tr('剪贴板中没有图片')))
      }

      // 临时添加事件监听器
      document.addEventListener('paste', handlePaste, { once: true })
      
      // 5秒后超时
      setTimeout(() => {
        document.removeEventListener('paste', handlePaste)
        reject(new Error(tr('粘贴超时')))
      }, 5000)
    })
  },

  // 检查是否为支持的图片格式
  isSupportedImageType(fileName: string) {
    const supportedExtensions = ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp', '.svg']
    const ext = fileName.toLowerCase().substring(fileName.lastIndexOf('.'))
    return supportedExtensions.includes(ext)
  },

  // 从拖拽事件中提取图片文件
  async saveFromDragEvent(e: { dataTransfer: DataTransfer }) {
    const files = Array.from<File>(e.dataTransfer.files)
    const imageFiles = files.filter(file => file.type.startsWith('image/'))
    
    if (imageFiles.length === 0) {
      throw new Error(tr('没有找到图片文件'))
    }

    const results = []
    for (const file of imageFiles) {
      try {
        const arrayBuffer = await file.arrayBuffer()
        const buffer = new Uint8Array(arrayBuffer)
        const imagePath = await this.saveFromBuffer(buffer, file.name)
        results.push({ imagePath, fileName: file.name })
      } catch (error) {
        console.error(`保存图片 ${file.name} 失败:`, error)
      }
    }

    return results
  }
}

export default imageAPI