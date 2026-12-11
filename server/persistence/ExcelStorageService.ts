import ExcelJS from 'exceljs';
import fs from 'fs';
import path from 'path';
import type {
  ChatMessageRecord,
  CoordinatorRole,
  DeliveryStatus,
  MessagePriority,
  RecoveryMetadataRow,
  TargetType,
  UserProfileRecord,
} from '../../src/types/lan.js';
import { systemLogBus } from '../logs/SystemLogBus.js';

export interface StoredUserRow extends UserProfileRecord {
  passwordHash: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const WORKBOOK_FILE = path.resolve(DATA_DIR, 'lan-continuity.xlsx');

function ensureInsideDataDir(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid file path outside data directory');
  }
  return resolved;
}

export class ExcelStorageService {
  private users = new Map<string, StoredUserRow>();
  private chatLogs: ChatMessageRecord[] = [];
  private recoveryMetadata: RecoveryMetadataRow[] = [];
  private lastSavedAt: string | null = null;
  private fileSizeBytes = 0;
  private writeChain: Promise<void> = Promise.resolve();

  async init(): Promise<void> {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const safeFile = ensureInsideDataDir(WORKBOOK_FILE);
    if (fs.existsSync(safeFile)) {
      await this.loadFromDisk();
      systemLogBus.log(
        'EXCEL',
        'SUCCESS',
        `Loaded persistent workbook from ${path.basename(safeFile)} (${this.users.size} users, ${this.chatLogs.length} messages, ${this.recoveryMetadata.length} recovery events)`
      );
    } else {
      await this.flushToDisk();
      systemLogBus.log('EXCEL', 'INFO', `Initialized new persistent Excel workbook at ${path.basename(safeFile)}`);
    }
  }

  async loadFromDisk(): Promise<void> {
    const safeFile = ensureInsideDataDir(WORKBOOK_FILE);
    if (!fs.existsSync(safeFile)) {
      return;
    }
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(safeFile);

    const nextUsers = new Map<string, StoredUserRow>();
    const usersSheet = workbook.getWorksheet('User Profiles');
    if (usersSheet) {
      usersSheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return;
        const userId = String(row.getCell(1).value ?? '').trim();
        const username = String(row.getCell(2).value ?? '').trim();
        if (!userId || !username) return;
        const displayName = String(row.getCell(3).value ?? username);
        const role = (String(row.getCell(4).value ?? 'ENGINEER') as StoredUserRow['role']);
        const registeredAt = String(row.getCell(5).value ?? new Date().toISOString());
        const accountStatus = (String(row.getCell(6).value ?? 'ACTIVE') as StoredUserRow['accountStatus']);
        const passwordHash = String(row.getCell(7).value ?? '');
        nextUsers.set(username.toLowerCase(), {
          userId,
          username,
          displayName,
          role,
          registeredAt,
          accountStatus,
          passwordHash,
          online: false,
          lastSeenAt: registeredAt,
          activeCoordinator: null,
        });
      });
    }

    const nextChatLogs: ChatMessageRecord[] = [];
    const chatSheet = workbook.getWorksheet('Chat Logs');
    if (chatSheet) {
      chatSheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return;
        const messageId = String(row.getCell(1).value ?? '').trim();
        if (!messageId) return;
        const senderUsername = String(row.getCell(2).value ?? 'unknown');
        const targetId = String(row.getCell(3).value ?? 'general-lan');
        const targetType = (String(row.getCell(4).value ?? 'GROUP') as TargetType);
        const priority = (String(row.getCell(5).value ?? 'NORMAL') as MessagePriority);
        const content = String(row.getCell(6).value ?? '');
        const timestamp = String(row.getCell(7).value ?? new Date().toISOString());
        const sequenceNumber = Number(row.getCell(8).value ?? 0);
        const deliveryStatus = (String(row.getCell(9).value ?? 'DELIVERED') as DeliveryStatus);
        const handledByCoordinator = (String(row.getCell(10).value ?? 'PRIMARY') as CoordinatorRole);
        const senderId = String(row.getCell(11).value ?? senderUsername);

        nextChatLogs.push({
          messageId,
          senderId,
          senderUsername,
          targetType,
          targetId,
          priority,
          content,
          timestamp,
          sequenceNumber,
          deliveryStatus,
          handledByCoordinator,
        });
      });
    }

    const nextRecovery: RecoveryMetadataRow[] = [];
    const recoverySheet = workbook.getWorksheet('Recovery Metadata');
    if (recoverySheet) {
      recoverySheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return;
        const failureId = String(row.getCell(1).value ?? '').trim();
        if (!failureId) return;
        nextRecovery.push({
          failureId,
          failureTimestamp: String(row.getCell(2).value ?? ''),
          failedCoordinator: String(row.getCell(3).value ?? 'PRIMARY'),
          recoveryStage: String(row.getCell(4).value ?? 'Resume'),
          recoveryDurationMs: Number(row.getCell(5).value ?? 0),
          recoveryResult: String(row.getCell(6).value ?? 'SUCCESS'),
          triggerReason: String(row.getCell(7).value ?? ''),
          restoredSessions: Number(row.getCell(8).value ?? 0),
        });
      });
    }

    this.users = nextUsers;
    this.chatLogs = nextChatLogs;
    this.recoveryMetadata = nextRecovery;

    const stats = fs.statSync(safeFile);
    this.fileSizeBytes = stats.size;
    this.lastSavedAt = stats.mtime.toISOString();
  }

  flushToDisk(): Promise<void> {
    this.writeChain = this.writeChain
      .then(() => this.writeWorkbookAtomic())
      .catch((err) => {
        systemLogBus.log('EXCEL', 'ERROR', `Workbook write failed: ${err instanceof Error ? err.message : String(err)}`);
      });
    return this.writeChain;
  }

  private async writeWorkbookAtomic(): Promise<void> {
    const safeFile = ensureInsideDataDir(WORKBOOK_FILE);
    const tempFile = ensureInsideDataDir(path.resolve(DATA_DIR, 'lan-continuity.tmp.xlsx'));

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'LAN-Continuity ALCRA System';
    workbook.modified = new Date();

    const usersSheet = workbook.addWorksheet('User Profiles');
    usersSheet.columns = [
      { header: 'User ID', key: 'userId', width: 18 },
      { header: 'Username', key: 'username', width: 20 },
      { header: 'Display Name', key: 'displayName', width: 24 },
      { header: 'Role', key: 'role', width: 14 },
      { header: 'Registration Timestamp', key: 'registeredAt', width: 28 },
      { header: 'Account Status', key: 'accountStatus', width: 16 },
      { header: 'Password Hash (Scrypt)', key: 'passwordHash', width: 42 },
    ];
    usersSheet.getRow(1).font = { bold: true };
    for (const user of this.users.values()) {
      usersSheet.addRow({
        userId: user.userId,
        username: user.username,
        displayName: user.displayName,
        role: user.role,
        registeredAt: user.registeredAt,
        accountStatus: user.accountStatus,
        passwordHash: user.passwordHash,
      });
    }

    const chatSheet = workbook.addWorksheet('Chat Logs');
    chatSheet.columns = [
      { header: 'Message ID', key: 'messageId', width: 22 },
      { header: 'Sender', key: 'senderUsername', width: 18 },
      { header: 'Receiver / Group', key: 'targetId', width: 20 },
      { header: 'Target Type', key: 'targetType', width: 14 },
      { header: 'Priority', key: 'priority', width: 12 },
      { header: 'Message Content', key: 'content', width: 48 },
      { header: 'Timestamp', key: 'timestamp', width: 28 },
      { header: 'Sequence Number', key: 'sequenceNumber', width: 16 },
      { header: 'Delivery Status', key: 'deliveryStatus', width: 16 },
      { header: 'Coordinator', key: 'handledByCoordinator', width: 14 },
      { header: 'Sender ID', key: 'senderId', width: 18 },
    ];
    chatSheet.getRow(1).font = { bold: true };
    for (const msg of this.chatLogs) {
      chatSheet.addRow({
        messageId: msg.messageId,
        senderUsername: msg.senderUsername,
        targetId: msg.targetId,
        targetType: msg.targetType,
        priority: msg.priority,
        content: msg.content,
        timestamp: msg.timestamp,
        sequenceNumber: msg.sequenceNumber,
        deliveryStatus: msg.deliveryStatus,
        handledByCoordinator: msg.handledByCoordinator,
        senderId: msg.senderId,
      });
    }

    const recoverySheet = workbook.addWorksheet('Recovery Metadata');
    recoverySheet.columns = [
      { header: 'Failure ID', key: 'failureId', width: 20 },
      { header: 'Failure Timestamp', key: 'failureTimestamp', width: 28 },
      { header: 'Failed Coordinator', key: 'failedCoordinator', width: 20 },
      { header: 'Recovery Stage', key: 'recoveryStage', width: 18 },
      { header: 'Recovery Duration (ms)', key: 'recoveryDurationMs', width: 22 },
      { header: 'Recovery Result', key: 'recoveryResult', width: 18 },
      { header: 'Trigger Reason', key: 'triggerReason', width: 38 },
      { header: 'Restored Sessions', key: 'restoredSessions', width: 18 },
    ];
    recoverySheet.getRow(1).font = { bold: true };
    for (const rec of this.recoveryMetadata) {
      recoverySheet.addRow(rec);
    }

    await workbook.xlsx.writeFile(tempFile);
    fs.renameSync(tempFile, safeFile);

    const stats = fs.statSync(safeFile);
    this.fileSizeBytes = stats.size;
    this.lastSavedAt = new Date().toISOString();
  }

  getWorkbookPath(): string {
    return ensureInsideDataDir(WORKBOOK_FILE);
  }

  getStats() {
    return {
      filePath: 'data/lan-continuity.xlsx',
      lastSavedAt: this.lastSavedAt,
      userProfilesCount: this.users.size,
      chatLogsCount: this.chatLogs.length,
      recoveryMetadataCount: this.recoveryMetadata.length,
      fileSizeBytes: this.fileSizeBytes,
    };
  }

  getAllUsers(): StoredUserRow[] {
    return Array.from(this.users.values());
  }

  getPublicUsers(): UserProfileRecord[] {
    return Array.from(this.users.values()).map(({ passwordHash: _ph, ...rest }) => rest);
  }

  findUserByUsername(username: string): StoredUserRow | undefined {
    return this.users.get(username.toLowerCase());
  }

  findUserById(userId: string): StoredUserRow | undefined {
    for (const user of this.users.values()) {
      if (user.userId === userId) return user;
    }
    return undefined;
  }

  async upsertUser(user: StoredUserRow): Promise<void> {
    this.users.set(user.username.toLowerCase(), user);
    await this.flushToDisk();
  }

  setUserOnlineState(userId: string, online: boolean, coordinator: CoordinatorRole | null): void {
    for (const user of this.users.values()) {
      if (user.userId === userId) {
        user.online = online;
        user.lastSeenAt = new Date().toISOString();
        user.activeCoordinator = coordinator;
      }
    }
  }

  async appendChatMessage(msg: ChatMessageRecord): Promise<void> {
    const idx = this.chatLogs.findIndex((m) => m.messageId === msg.messageId);
    if (idx >= 0) {
      this.chatLogs[idx] = msg;
    } else {
      this.chatLogs.push(msg);
    }
    await this.flushToDisk();
  }

  async updateMessageDeliveryStatus(
    messageId: string,
    status: DeliveryStatus,
    coordinator?: CoordinatorRole
  ): Promise<void> {
    const msg = this.chatLogs.find((m) => m.messageId === messageId);
    if (msg) {
      msg.deliveryStatus = status;
      if (coordinator) {
        msg.handledByCoordinator = coordinator;
      }
      await this.flushToDisk();
    }
  }

  getChatLogs(): ChatMessageRecord[] {
    return [...this.chatLogs];
  }

  getMaxSequenceNumber(): number {
    let max = 0;
    for (const m of this.chatLogs) {
      if (m.sequenceNumber > max) max = m.sequenceNumber;
    }
    return max;
  }

  async appendRecoveryMetadata(row: RecoveryMetadataRow): Promise<void> {
    const idx = this.recoveryMetadata.findIndex((r) => r.failureId === row.failureId);
    if (idx >= 0) {
      this.recoveryMetadata[idx] = row;
    } else {
      this.recoveryMetadata.unshift(row);
    }
    await this.flushToDisk();
  }

  getRecoveryMetadata(): RecoveryMetadataRow[] {
    return [...this.recoveryMetadata];
  }

  getSheetPreview() {
    return {
      userProfiles: Array.from(this.users.values()).map((u) => ({
        userId: u.userId,
        username: u.username,
        displayName: u.displayName,
        role: u.role,
        registeredAt: u.registeredAt,
        accountStatus: u.accountStatus,
      })),
      chatLogs: this.chatLogs.slice(-250).reverse(),
      recoveryMetadata: this.recoveryMetadata,
    };
  }
}

export const excelStorage = new ExcelStorageService();
