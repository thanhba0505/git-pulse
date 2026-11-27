import { PrismaService } from '../prisma/prisma.service';
import { ReportsService } from './reports.service';

describe('ReportsService pagination', () => {
  const userId = 'user-reports-1';

  let mockPrisma: {
    reportHistory: {
      findMany: jest.Mock;
      count: jest.Mock;
    };
    reportSubmission: {
      findMany: jest.Mock;
      count: jest.Mock;
      deleteMany: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let service: ReportsService;

  beforeEach(() => {
    mockPrisma = {
      reportHistory: {
        findMany: jest.fn().mockResolvedValue([{ id: 'rep-1' }]),
        count: jest.fn().mockResolvedValue(19),
      },
      reportSubmission: {
        findMany: jest.fn().mockResolvedValue([{ id: 'sub-1' }]),
        count: jest.fn().mockResolvedValue(0),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: jest
        .fn()
        .mockImplementation(async (ops: Promise<unknown>[]) => Promise.all(ops)),
    };

    service = new ReportsService(mockPrisma as unknown as PrismaService);
  });

  it('paginates summaries and computes totalPages with clamped pageSize', async () => {
    const result = await service.listSummariesPaginated(userId, 2, 8);

    expect(mockPrisma.reportHistory.findMany).toHaveBeenCalledWith({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      skip: 8,
      take: 8,
    });
    expect(result).toEqual({
      items: [{ id: 'rep-1' }],
      total: 19,
      page: 2,
      pageSize: 8,
      totalPages: 3,
    });
  });

  it('returns totalPages >= 1 when submissions are empty and deletes owned records', async () => {
    const result = await service.listSubmissionsPaginated(userId, 0, 200);

    expect(mockPrisma.reportSubmission.findMany).toHaveBeenCalledWith({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      skip: 0,
      take: 50,
    });
    expect(result.page).toBe(1);
    expect(result.pageSize).toBe(50);
    expect(result.totalPages).toBe(1);

    await service.deleteSubmission(userId, 'sub-1');
    expect(mockPrisma.reportSubmission.deleteMany).toHaveBeenCalledWith({
      where: { id: 'sub-1', userId },
    });
  });
});
