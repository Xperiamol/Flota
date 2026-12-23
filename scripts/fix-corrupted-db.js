/**
 * 修复损坏的数据库
 * 处理 SQLITE_CORRUPT_VTAB 错误
 */

const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

function getUserDataPath() {
  if (process.platform === 'win32') {
    const roamingDir = process.env.APPDATA ||
      path.join(process.env.USERPROFILE || process.env.HOME, 'AppData', 'Roaming');
    return path.join(roamingDir, 'Flota');
  }

  if (process.platform === 'darwin') {
    return path.join(process.env.HOME, 'Library', 'Application Support', 'Flota');
  }

  return path.join(process.env.XDG_CONFIG_HOME || path.join(process.env.HOME, '.config'), 'Flota');
}

// 数据库路径，支持通过 FLOTA_DB_PATH 手动指定。
const prodDbPath = process.env.FLOTA_DB_PATH || path.join(getUserDataPath(), 'database', 'flota.db');

console.log('🔧 开始修复数据库...\n');
console.log('数据库路径:', prodDbPath);

if (!fs.existsSync(prodDbPath)) {
  console.error('❌ 数据库文件不存在');
  process.exit(1);
}

try {
  // 1. 创建备份
  const timestamp = Date.now();
  const backupPath = `${prodDbPath}.backup.${timestamp}`;
  fs.copyFileSync(prodDbPath, backupPath);
  console.log('✅ 已创建备份:', backupPath);

  // 2. 打开数据库
  console.log('\n📂 打开数据库...');
  const db = new Database(prodDbPath);

  // 3. 执行 WAL checkpoint，将 WAL 文件内容合并到主数据库
  console.log('🔄 执行 WAL checkpoint...');
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
    console.log('✅ WAL checkpoint 完成');
  } catch (error) {
    console.error('⚠️  WAL checkpoint 失败:', error.message);
  }

  // 4. 检查完整性
  console.log('\n🔍 检查数据库完整性...');
  try {
    const integrityCheck = db.pragma('integrity_check');
    if (integrityCheck[0].integrity_check === 'ok') {
      console.log('✅ 数据库完整性检查通过');
    } else {
      console.log('⚠️  发现完整性问题:', integrityCheck);
    }
  } catch (error) {
    console.error('❌ 完整性检查失败:', error.message);
  }

  // 5. 清除旧版全文索引（应用已不再使用）
  console.log('\n🔨 清除旧版全文索引...');
  try {
    db.exec('DROP TRIGGER IF EXISTS notes_fts_insert');
    db.exec('DROP TRIGGER IF EXISTS notes_fts_update');
    db.exec('DROP TRIGGER IF EXISTS notes_fts_delete');
    db.exec('DROP TABLE IF EXISTS notes_fts');
    console.log('✅ 已清除');
  } catch (error) {
    console.error('⚠️  清除失败:', error.message);
  }

  // 6. 优化数据库
  console.log('\n⚡ 优化数据库...');
  try {
    db.exec('VACUUM');
    console.log('✅ VACUUM 完成');
  } catch (error) {
    console.error('⚠️  VACUUM 失败:', error.message);
  }

  // 7. 分析数据库
  try {
    db.exec('ANALYZE');
    console.log('✅ ANALYZE 完成');
  } catch (error) {
    console.error('⚠️  ANALYZE 失败:', error.message);
  }

  // 8. 显示数据库信息
  console.log('\n📊 数据库信息:');
  try {
    const noteCount = db.prepare('SELECT COUNT(*) as count FROM notes WHERE is_deleted = 0').get();
    const todoCount = db.prepare('SELECT COUNT(*) as count FROM todos WHERE is_deleted = 0').get();
    console.log('  - 笔记数量:', noteCount.count);
    console.log('  - 待办数量:', todoCount.count);
  } catch (error) {
    console.error('⚠️  无法获取数据统计:', error.message);
  }

  db.close();
  console.log('\n✅ 数据库修复完成！');

} catch (error) {
  console.error('\n❌ 修复失败:', error.message);
  console.error(error);
  process.exit(1);
}
