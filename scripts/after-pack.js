/**
 * electron-builder afterPack 钩子
 * 恢复开发环境的真实 sharp（由 beforePack 钩子备份）。
 * 其他平台的原生二进制在 beforePack 里就排除了，不进 asar。
 */
const fs = require('fs');
const path = require('path');

module.exports = async ({ packager }) => {
  const projectRoot = packager.projectDir;
  const sharpDir = path.join(projectRoot, 'node_modules', 'sharp');
  const sharpBak = path.join(projectRoot, 'node_modules', '.sharp_dev_backup');
  if (fs.existsSync(sharpBak)) {
    if (fs.existsSync(sharpDir)) {
      fs.rmSync(sharpDir, { recursive: true, force: true });
    }
    fs.renameSync(sharpBak, sharpDir);
    console.log('[afterPack] Real sharp restored from backup');
  }
};
