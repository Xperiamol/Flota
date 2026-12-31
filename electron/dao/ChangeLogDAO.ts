import databaseManagerModule = require('./DatabaseManager')
const { getInstance } = databaseManagerModule;
import deviceIdManagerModule = require('../utils/DeviceIdManager')
const { getInstance: getDeviceIdManager } = deviceIdManagerModule;

/**
 * 变更记录：哪一天动过哪条笔记 / 待办，供活动热力图和日历使用。
 * 只记标识，不留正文：副本没有人读，却会让数据库随每次自动保存变大，还会在上锁或彻底删除后留下明文。
 */
class ChangeLogDAO {
  dbManager: ReturnType<typeof getInstance>

  constructor() {
    this.dbManager = getInstance();
  }

  getDB() {
    return this.dbManager.getDatabase();
  }

  /**
   * @param {'note' | 'todo'} entityType
   * @param {{ id: number, sync_id?: string }} entity - 记下 sync_id，跨设备也能对上
   * @param {'create' | 'update' | 'delete' | 'restore'} operation
   */
  logChange(entityType, entity, operation) {
    this.getDB().prepare(`
      INSERT INTO changes (entity_type, entity_id, operation, device_id, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(entityType, entity.sync_id || entity.id, operation, getDeviceIdManager().getDeviceId(), new Date().toISOString());
  }

  /** 指定日期范围内（本地日期，含两端）每天改动过的实体：[{ day, entity_id }] */
  getEntityActivity(entityType, startDay, endDay) {
    const db = this.getDB();
    return db.prepare(`
      SELECT date(created_at, 'localtime') AS day, entity_id
      FROM changes
      WHERE entity_type = ?
        AND operation IN ('update', 'restore')
        AND date(created_at, 'localtime') BETWEEN ? AND ?
      GROUP BY day, entity_id
    `).all(entityType, String(startDay), String(endDay));
  }

  /**
   * 按本地日期统计活动次数（活动热力图），delete 不计入
   * @returns {Object} { 'YYYY-MM-DD': count, ... }
   */
  getDailyActivityCounts(entityType, days = 90) {
    const db = this.getDB();
    const stmt = db.prepare(`
      SELECT date(created_at, 'localtime') AS day, COUNT(*) AS count
      FROM changes
      WHERE entity_type = ?
        AND operation IN ('create', 'update', 'restore')
        AND date(created_at, 'localtime') >= date('now', 'localtime', ?)
      GROUP BY day
    `);

    const rows = stmt.all(entityType, `-${Math.max(0, days - 1)} days`);
    const result = {};
    for (const row of rows) {
      result[row.day] = row.count;
    }
    return result;
  }
}

export = ChangeLogDAO;
