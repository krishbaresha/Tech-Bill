import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CreditStatus, CreditType } from '@prisma/client';
import { CreditService } from './credit.service';

/**
 * In-memory transactional mock of PrismaService for CreditService verification.
 * Simulates credit_records, credit_payments, and atomic $transaction rollback.
 */
function createMockPrisma() {
  let records: any[] = [];
  let payments: any[] = [];
  let seq = 1;

  const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

  const api: any = {
    creditRecord: {
      create: async ({ data }: any) => {
        const rec = {
          id: `00000000-0000-0000-0000-${String(seq++).padStart(12, '0')}`,
          ...data,
          date: new Date(data.date),
          createdAt: new Date(Date.now() + seq),
          status: data.status ?? CreditStatus.PENDING,
          customer: data.customerId
            ? { id: data.customerId, name: data.personName ?? 'Customer', phone: '0300-0000000' }
            : null,
          supplier: data.supplierId
            ? { id: data.supplierId, name: data.personName ?? 'Supplier', phone: '0300-1111111' }
            : null,
        };
        records.push(rec);
        return clone(rec);
      },
      findMany: async ({ where, orderBy }: any) => {
        let res = records.filter((r) => {
          if (where.tenantId && r.tenantId !== where.tenantId) return false;
          if (where.type && r.type !== where.type) return false;
          if (where.status && r.status !== where.status) return false;
          if (where.customerId !== undefined && r.customerId !== where.customerId) return false;
          if (where.supplierId !== undefined && r.supplierId !== where.supplierId) return false;
          if (where.dueAmount?.gt !== undefined && !(Number(r.dueAmount) > where.dueAmount.gt)) return false;
          if (where.personName?.equals) {
            if ((r.personName ?? '').toLowerCase() !== where.personName.equals.toLowerCase()) return false;
          }
          return true;
        });

        if (Array.isArray(orderBy) && orderBy[0]?.date === 'asc') {
          res = [...res].sort((a, b) => a.createdAt - b.createdAt);
        }

        return res.map((r) => ({
          ...clone(r),
          date: new Date(r.date),
          creditPayments: payments
            .filter((p) => p.creditRecordId === r.id)
            .map((p) => ({ ...clone(p), date: new Date(p.date) })),
        }));
      },
      findFirst: async ({ where }: any) => {
        const found = records.find(
          (r) => r.id === where.id && (!where.tenantId || r.tenantId === where.tenantId),
        );
        return found ? clone(found) : null;
      },
      update: async ({ where, data }: any) => {
        const idx = records.findIndex((r) => r.id === where.id);
        if (idx === -1) throw new Error('Record not found');
        records[idx] = { ...records[idx], ...data };
        return clone(records[idx]);
      },
    },
    creditPayment: {
      create: async ({ data }: any) => {
        const p = {
          id: `10000000-0000-0000-0000-${String(seq++).padStart(12, '0')}`,
          ...data,
          date: data.date ? new Date(data.date) : new Date(),
        };
        payments.push(p);
        return clone(p);
      },
    },
    $executeRaw: async () => 1,
    $transaction: async (fn: (tx: any) => Promise<any>) => {
      const snapRecords = clone(records);
      const snapPayments = clone(payments);
      try {
        return await fn(api);
      } catch (err) {
        records = snapRecords;
        payments = snapPayments;
        throw err;
      }
    },
    _getPayments: () => payments,
    _getRecords: () => records,
  };

  return api;
}

describe('CreditService — Consolidated Ledgers & FIFO Settlement', () => {
  const TENANT_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const TENANT_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const CUST_HUSSAIN = '11111111-1111-1111-1111-111111111111';
  const CUST_HUSSAIN_2 = '22222222-2222-2222-2222-222222222222';
  const SUP_ABC = '33333333-3333-3333-3333-333333333333';

  it('TEST 1–4 & 6–7: Customer 20k+30k+50k=100k, partial 25k -> 75k, 50k -> 25k, 25k -> 0, overpayment rejected, single consolidated payment history', async () => {
    const prisma = createMockPrisma();
    const service = new CreditService(prisma);

    await service.createCredit(
      { type: CreditType.CUSTOMER, customerId: CUST_HUSSAIN, personName: 'Hussain', amount: 20000, date: '2026-12-01', description: 'Entry 1' },
      TENANT_A,
    );
    await service.createCredit(
      { type: CreditType.CUSTOMER, customerId: CUST_HUSSAIN, personName: 'Hussain', amount: 30000, date: '2026-12-02', description: 'Entry 2' },
      TENANT_A,
    );
    await service.createCredit(
      { type: CreditType.CUSTOMER, customerId: CUST_HUSSAIN, personName: 'Hussain', amount: 50000, date: '2026-12-03', description: 'Entry 3' },
      TENANT_A,
    );

    // TEST 1: Initial consolidated balance = 100,000
    let ledgers = await service.getLedgers(TENANT_A, CreditType.CUSTOMER);
    expect(ledgers).toHaveLength(1);
    expect(ledgers[0].totalAmount).toBe(100000);
    expect(ledgers[0].totalPaid).toBe(0);
    expect(ledgers[0].remainingBalance).toBe(100000);

    // TEST 2: Single Rs. 25,000 payment (spans Entry 1 = 20k + Entry 2 = 5k)
    const settle1 = await service.settleLedger(
      { type: CreditType.CUSTOMER, customerId: CUST_HUSSAIN, amount: 25000, paymentMethod: 'cash', notes: 'Installment 1' },
      TENANT_A,
    );
    expect(settle1.settledAmount).toBe(25000);
    expect(settle1.remainingBalance).toBe(75000);
    expect(settle1.settledEntries).toHaveLength(2);

    ledgers = await service.getLedgers(TENANT_A, CreditType.CUSTOMER);
    expect(ledgers[0].totalAmount).toBe(100000);
    expect(ledgers[0].totalPaid).toBe(25000);
    expect(ledgers[0].remainingBalance).toBe(75000);
    // Consolidated as ONE payment transaction in paymentHistory!
    expect(ledgers[0].paymentHistory).toHaveLength(1);
    expect(ledgers[0].paymentHistory[0].amount).toBe(25000);
    expect(ledgers[0].paymentHistory[0].allocations).toHaveLength(2);

    // TEST 6: Overpayment (> 75,000) must be rejected & rolled back
    await expect(
      service.settleLedger(
        { type: CreditType.CUSTOMER, customerId: CUST_HUSSAIN, amount: 80000 },
        TENANT_A,
      ),
    ).rejects.toThrow(BadRequestException);

    // TEST 3: Pay 50,000 -> Paid 75,000, Remaining 25,000
    await service.settleLedger(
      { type: CreditType.CUSTOMER, customerId: CUST_HUSSAIN, amount: 50000, paymentMethod: 'bank_transfer' },
      TENANT_A,
    );
    ledgers = await service.getLedgers(TENANT_A, CreditType.CUSTOMER);
    expect(ledgers[0].totalPaid).toBe(75000);
    expect(ledgers[0].remainingBalance).toBe(25000);
    expect(ledgers[0].paymentHistory).toHaveLength(2);

    // TEST 4: Pay remaining 25,000 -> Paid 100,000, Remaining 0
    await service.settleLedger(
      { type: CreditType.CUSTOMER, customerId: CUST_HUSSAIN, amount: 25000 },
      TENANT_A,
    );
    ledgers = await service.getLedgers(TENANT_A, CreditType.CUSTOMER);
    expect(ledgers[0].totalPaid).toBe(100000);
    expect(ledgers[0].remainingBalance).toBe(0);
    expect(ledgers[0].paymentHistory).toHaveLength(3);

    // TEST 7: All 3 historical credit entries remain intact
    expect(ledgers[0].entries).toHaveLength(3);
  });

  it('TEST 5: Vendor 40k+35k+25k=100k and partial 25k -> Remaining 75k', async () => {
    const prisma = createMockPrisma();
    const service = new CreditService(prisma);

    await service.createCredit(
      { type: CreditType.SUPPLIER, supplierId: SUP_ABC, personName: 'Vendor ABC', amount: 40000, date: '2026-12-01' },
      TENANT_A,
    );
    await service.createCredit(
      { type: CreditType.SUPPLIER, supplierId: SUP_ABC, personName: 'Vendor ABC', amount: 35000, date: '2026-12-02' },
      TENANT_A,
    );
    await service.createCredit(
      { type: CreditType.SUPPLIER, supplierId: SUP_ABC, personName: 'Vendor ABC', amount: 25000, date: '2026-12-03' },
      TENANT_A,
    );

    const settle = await service.settleLedger(
      { type: CreditType.SUPPLIER, supplierId: SUP_ABC, amount: 25000, paymentMethod: 'cash' },
      TENANT_A,
    );
    expect(settle.remainingBalance).toBe(75000);

    const vendorLedgers = await service.getLedgers(TENANT_A, CreditType.SUPPLIER);
    expect(vendorLedgers).toHaveLength(1);
    expect(vendorLedgers[0].totalAmount).toBe(100000);
    expect(vendorLedgers[0].totalPaid).toBe(25000);
    expect(vendorLedgers[0].remainingBalance).toBe(75000);
  });

  it('TEST 9 & 11: Tenant isolation and two customers with same name but different IDs never merge', async () => {
    const prisma = createMockPrisma();
    const service = new CreditService(prisma);

    await service.createCredit(
      { type: CreditType.CUSTOMER, customerId: CUST_HUSSAIN, personName: 'Hussain', amount: 10000, date: '2026-12-01' },
      TENANT_A,
    );
    await service.createCredit(
      { type: CreditType.CUSTOMER, customerId: CUST_HUSSAIN_2, personName: 'Hussain', amount: 15000, date: '2026-12-01' },
      TENANT_A,
    );
    await service.createCredit(
      { type: CreditType.CUSTOMER, customerId: CUST_HUSSAIN, personName: 'Hussain', amount: 50000, date: '2026-12-01' },
      TENANT_B,
    );

    const ledgersA = await service.getLedgers(TENANT_A, CreditType.CUSTOMER);
    const ledgersB = await service.getLedgers(TENANT_B, CreditType.CUSTOMER);

    expect(ledgersA).toHaveLength(2);
    expect(ledgersB).toHaveLength(1);
    expect(ledgersB[0].totalAmount).toBe(50000);

    await expect(
      service.settleLedger(
        { type: CreditType.CUSTOMER, customerId: CUST_HUSSAIN_2, amount: 5000 },
        TENANT_B,
      ),
    ).rejects.toThrow(NotFoundException);
  });
});
