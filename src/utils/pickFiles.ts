/** 网页版没有系统的打开对话框，用浏览器自己的选文件；取消时返回空数组 */
export const pickFiles = ({ accept = '', multiple = false } = {}) => new Promise<File[]>((resolve) => {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept, multiple })
  input.onchange = () => resolve([...input.files])
  input.oncancel = () => resolve([])
  input.click()
})

export const readAsDataUrl = (file: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result as string)
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(file)
})
