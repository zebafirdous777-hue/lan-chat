import { EventEmitter } from 'events';
import { randomUUID } from 'crypto';
import type { SystemLogEntry } from '../../src/types/lan.js';

class SystemLogBusImpl extends EventEmitter {
  private logs: SystemLogEntry[] = [];
  private readonly maxLogs = 500;

  log(
    module: SystemLogEntry['module'],
    level: SystemLogEntry['level'],
    message: string
  ): SystemLogEntry {
    const entry: SystemLogEntry = {
      logId: `LOG-${randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      module,
      level,
      message,
    };
    this.logs.unshift(entry);
    if (this.logs.length > this.maxLogs) {
      this.logs.length = this.maxLogs;
    }
    this.emit('log', entry);
    return entry;
  }

  getLogs(limit = 200): SystemLogEntry[] {
    return this.logs.slice(0, limit);
  }
}

export const systemLogBus = new SystemLogBusImpl();
