import type { Queue } from 'bullmq';

/**
 * The API-side job helpers with a fake queue (the Jest environment has no Redis). The real
 * BullMQ path is exercised against Redis and the worker in the running stack.
 */

const fakeQueue = {
  getJobCounts: jest.fn(),
  add: jest.fn(),
  getJobs: jest.fn(),
  getJobScheduler: jest.fn(),
  close: jest.fn(),
};
const fakeRedis = { status: 'ready' };

jest.mock('../../src/config/redis', () => ({ getRedis: () => fakeRedis }));
jest.mock('../../src/jobs/queues', () => ({
  ...jest.requireActual('../../src/jobs/queues'),
  createQueue: () => fakeQueue as unknown as Queue,
}));

// Imported after the mocks are registered.
import { closeCatalogueQueue, getDuplicateScanStatus, requestDuplicateScan } from '../../src/jobs/catalogue-jobs';

const report = { checked: 12, reviewsRaised: 2, identitiesRefreshed: 0, startedAt: '2026-11-25T08:30:00.000Z', finishedAt: '2026-11-25T08:30:02.000Z' };

beforeEach(async () => {
  fakeRedis.status = 'ready';
  fakeQueue.getJobCounts.mockResolvedValue({ waiting: 0, active: 0, prioritized: 0 });
  fakeQueue.getJobs.mockResolvedValue([]);
  fakeQueue.getJobScheduler.mockResolvedValue({ next: Date.parse('2026-11-26T08:30:00.000Z') });
  await closeCatalogueQueue();
});

describe('requestDuplicateScan', () => {
  it('queues a scan with a deduplication id', async () => {
    await expect(requestDuplicateScan('user-1')).resolves.toEqual({ queued: true, alreadyQueued: false });
    expect(fakeQueue.add).toHaveBeenCalledWith('duplicate-scan', { requestedBy: 'user-1' }, expect.objectContaining({ deduplication: { id: 'duplicate-scan' } }));
  });

  it('does not queue a second scan while one is waiting or running', async () => {
    fakeQueue.getJobCounts.mockResolvedValue({ waiting: 0, active: 1, prioritized: 0 });
    await expect(requestDuplicateScan(null)).resolves.toEqual({ queued: true, alreadyQueued: true });
    expect(fakeQueue.add).not.toHaveBeenCalled();
  });

  it('reports that nothing was queued when Redis is not ready', async () => {
    fakeRedis.status = 'reconnecting';
    await expect(requestDuplicateScan(null)).resolves.toEqual({ queued: false, alreadyQueued: false });
    await expect(getDuplicateScanStatus()).resolves.toMatchObject({ available: false, state: 'unknown' });
  });
});

describe('getDuplicateScanStatus', () => {
  it('summarises the last run and the next scheduled run', async () => {
    fakeQueue.getJobs.mockImplementation(async (types: string[]) =>
      types[0] === 'completed' ? [{ returnvalue: report, data: { requestedBy: 'user-1' }, finishedOn: Date.parse(report.finishedAt) }] : [],
    );
    await expect(getDuplicateScanStatus()).resolves.toEqual({
      available: true,
      state: 'idle',
      lastRun: { ...report, requestedBy: 'user-1' },
      lastFailure: null,
      nextScheduledAt: '2026-11-26T08:30:00.000Z',
    });
  });

  it('reports queued and running scans', async () => {
    fakeQueue.getJobCounts.mockResolvedValue({ waiting: 1, active: 0, prioritized: 0 });
    await expect(getDuplicateScanStatus()).resolves.toMatchObject({ state: 'queued' });
    fakeQueue.getJobCounts.mockResolvedValue({ waiting: 0, active: 1, prioritized: 0 });
    await expect(getDuplicateScanStatus()).resolves.toMatchObject({ state: 'running' });
  });

  it('shows a failure only when it is newer than the last successful run', async () => {
    const failedAt = Date.parse('2026-11-25T09:00:00.000Z');
    fakeQueue.getJobs.mockImplementation(async (types: string[]) => {
      if (types[0] === 'completed') return [{ returnvalue: report, data: {}, finishedOn: Date.parse(report.finishedAt) }];
      return [{ finishedOn: failedAt, timestamp: failedAt, failedReason: 'MongoDB unavailable' }];
    });
    await expect(getDuplicateScanStatus()).resolves.toMatchObject({
      lastFailure: { failedAt: '2026-11-25T09:00:00.000Z', message: 'MongoDB unavailable' },
    });

    fakeQueue.getJobs.mockImplementation(async (types: string[]) => {
      if (types[0] === 'completed') return [{ returnvalue: report, data: {}, finishedOn: failedAt + 60_000 }];
      return [{ finishedOn: failedAt, timestamp: failedAt, failedReason: 'MongoDB unavailable' }];
    });
    await expect(getDuplicateScanStatus()).resolves.toMatchObject({ lastFailure: null });
  });
});
