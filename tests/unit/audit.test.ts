import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditDbClient } from '../../src/services/audit.service.js';

const mockReturning = vi.fn();
const mockValues = vi.fn().mockReturnValue({ returning: mockReturning });
const mockInsert = vi.fn().mockReturnValue({ values: mockValues });

const mockAuditLogsTable = { name: 'audit_logs' };

vi.mock('../../src/db/index.js', () => ({
  db: {
    insert: mockInsert,
  },
}));

vi.mock('../../src/db/schema/audit-logs.js', () => ({
  auditLogs: mockAuditLogsTable,
}));

const { writeAuditLog } = await import('../../src/services/audit.service.js');

describe('audit.service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('writes an audit log entry using the default db client', async () => {
    const fakeCreated = {
      id: 'audit-1',
      actorUserId: 'user-1',
      action: 'WINNER_UPDATED',
      entityType: 'winner',
      entityId: 'winner-1',
      beforeState: { title: 'Old' },
      afterState: { title: 'New' },
      ipAddress: '203.0.113.10',
      createdAt: new Date('2026-06-01T10:00:00Z'),
    };
    mockReturning.mockResolvedValueOnce([fakeCreated]);

    const result = await writeAuditLog({
      actorUserId: 'user-1',
      action: 'WINNER_UPDATED',
      entityType: 'winner',
      entityId: 'winner-1',
      beforeState: { title: 'Old' },
      afterState: { title: 'New' },
      ipAddress: '203.0.113.10',
    });

    expect(mockInsert).toHaveBeenCalledWith(mockAuditLogsTable);
    expect(mockValues).toHaveBeenCalledWith({
      actorUserId: 'user-1',
      action: 'WINNER_UPDATED',
      entityType: 'winner',
      entityId: 'winner-1',
      beforeState: { title: 'Old' },
      afterState: { title: 'New' },
      ipAddress: '203.0.113.10',
    });
    expect(result).toEqual(fakeCreated);
  });

  it('defaults optional fields to null when omitted', async () => {
    mockReturning.mockResolvedValueOnce([{ id: 'audit-2' }]);

    await writeAuditLog({
      actorUserId: null,
      action: 'CONFIG_UPDATED',
      entityType: 'event_config',
      entityId: 'cfg-1',
    });

    expect(mockValues).toHaveBeenCalledWith({
      actorUserId: null,
      action: 'CONFIG_UPDATED',
      entityType: 'event_config',
      entityId: 'cfg-1',
      beforeState: null,
      afterState: null,
      ipAddress: null,
    });
  });

  it('uses the provided transaction client when tx is passed', async () => {
    const txReturning = vi.fn().mockResolvedValueOnce([{ id: 'audit-tx-1' }]);
    const txValues = vi.fn().mockReturnValue({ returning: txReturning });
    const txInsert = vi.fn().mockReturnValue({ values: txValues });
    const fakeTx = { insert: txInsert } as unknown as AuditDbClient;

    const result = await writeAuditLog(
      {
        actorUserId: 'admin-1',
        action: 'USER_ROLE_CHANGED',
        entityType: 'user',
        entityId: 'user-2',
        beforeState: { role: 'CAPTAIN' },
        afterState: { role: 'ADMIN' },
      },
      fakeTx,
    );

    expect(mockInsert).not.toHaveBeenCalled();
    expect(txInsert).toHaveBeenCalledWith(mockAuditLogsTable);
    expect(txValues).toHaveBeenCalledWith({
      actorUserId: 'admin-1',
      action: 'USER_ROLE_CHANGED',
      entityType: 'user',
      entityId: 'user-2',
      beforeState: { role: 'CAPTAIN' },
      afterState: { role: 'ADMIN' },
      ipAddress: null,
    });
    expect(result).toEqual({ id: 'audit-tx-1' });
  });
});
