import crypto from 'crypto';
import type { UserProfileRecord } from '../../src/types/lan.js';
import { excelStorage, type StoredUserRow } from '../persistence/ExcelStorageService.js';
import { systemLogBus } from '../logs/SystemLogBus.js';

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export interface TokenPayload {
  userId: string;
  username: string;
  role: UserProfileRecord['role'];
  exp: number;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function signToken(payload: TokenPayload): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyToken(token: string): TokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.userId || !parsed.username || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export class AuthService {
  async registerUser(params: {
    username: string;
    displayName?: string;
    password: string;
    role?: UserProfileRecord['role'];
  }): Promise<{ user: UserProfileRecord; token: string }> {
    const cleanUsername = params.username.trim();
    if (!/^[a-zA-Z0-9_-]{3,24}$/.test(cleanUsername)) {
      throw new Error('Username must be 3-24 characters (letters, numbers, underscore, hyphen).');
    }
    if (typeof params.password !== 'string' || params.password.length < 4) {
      throw new Error('Password must be at least 4 characters.');
    }
    const existing = excelStorage.findUserByUsername(cleanUsername);
    if (existing) {
      throw new Error(`Username "${cleanUsername}" is already registered.`);
    }

    const now = new Date().toISOString();
    const role: UserProfileRecord['role'] =
      params.role === 'ADMIN' || params.role === 'OPERATOR' ? params.role : 'ENGINEER';

    const storedUser: StoredUserRow = {
      userId: `USR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      username: cleanUsername,
      displayName: (params.displayName || cleanUsername).trim().slice(0, 40),
      role,
      registeredAt: now,
      accountStatus: 'ACTIVE',
      passwordHash: hashPassword(params.password),
      online: false,
      lastSeenAt: now,
      activeCoordinator: null,
    };

    await excelStorage.upsertUser(storedUser);
    systemLogBus.log('AUTH', 'SUCCESS', `Registered user ${storedUser.username} (${storedUser.userId}) and saved to Excel`);

    const { passwordHash: _ph, ...publicUser } = storedUser;
    const token = signToken({
      userId: storedUser.userId,
      username: storedUser.username,
      role: storedUser.role,
      exp: Date.now() + 24 * 60 * 60 * 1000,
    });

    return { user: publicUser, token };
  }

  async loginUser(username: string, password: string): Promise<{ user: UserProfileRecord; token: string }> {
    const cleanUsername = (username || '').trim();
    const found = excelStorage.findUserByUsername(cleanUsername);
    if (!found) {
      throw new Error('Invalid username or password.');
    }
    if (found.accountStatus === 'SUSPENDED') {
      throw new Error('This account has been suspended by an administrator.');
    }
    if (!verifyPassword(password, found.passwordHash)) {
      throw new Error('Invalid username or password.');
    }

    found.lastSeenAt = new Date().toISOString();
    const { passwordHash: _ph, ...publicUser } = found;
    const token = signToken({
      userId: found.userId,
      username: found.username,
      role: found.role,
      exp: Date.now() + 24 * 60 * 60 * 1000,
    });

    systemLogBus.log('AUTH', 'INFO', `Authenticated user ${found.username} (${found.userId})`);
    return { user: publicUser, token };
  }

  async updateAccountStatus(
    userId: string,
    accountStatus: 'ACTIVE' | 'SUSPENDED'
  ): Promise<UserProfileRecord> {
    const found = excelStorage.findUserById(userId);
    if (!found) {
      throw new Error('User not found.');
    }
    found.accountStatus = accountStatus;
    await excelStorage.upsertUser(found);
    systemLogBus.log('AUTH', 'WARN', `Updated account status for ${found.username} -> ${accountStatus}`);
    const { passwordHash: _ph, ...publicUser } = found;
    return publicUser;
  }
}

export const authService = new AuthService();
