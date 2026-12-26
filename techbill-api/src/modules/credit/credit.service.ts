import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateCreditDto } from './dto/create-credit.dto';
import { RecordPaymentDto } from './dto/record-payment.dto';
import { SettleLedgerDto } from './dto/settle-ledger.dto';
import { CreditType, CreditStatus, Prisma } from '@prisma/client';

export interface PaymentAllocationItem {
  creditRecordId: string;
  entryDescription: string | null;
  amount: number;
}

export interface ConsolidatedPaymentHistoryItem {
  id: string;
  settlementId: string | null;
  transactionRef: string;
  creditRecordId: string;
  entryDescription: string | null;
  amount: number;
  paymentMethod: string | null;
  notes: string | null;
  date: string;
  allocations: PaymentAllocationItem[];
}

export interface LedgerPartySummary {
  partyKey: string;
  type: CreditType;
  name: string;
  phone: string | null;
  customerId: string | null;
  supplierId: string | null;
  totalAmount: number;
  totalPaid: number;
  remainingBalance: number;
  entriesCount: number;
  pendingCount: number;
  lastActivityDate: string;
  entries: unknown[];
  paymentHistory: ConsolidatedPaymentHistoryItem[];
}

@Injectable()
export class CreditService {
  constructor(private prisma: PrismaService) {}

  async createCredit(dto: CreateCreditDto, tenantId: string) {
    return this.prisma.creditRecord.create({
      data: {
        type: dto.type,
        amount: dto.amount,
        dueAmount: dto.amount,
        paidAmount: 0,
        description: dto.description,
        date: new Date(dto.date),
        personName: dto.personName?.trim() || undefined,
        customerId:
          dto.type === CreditType.CUSTOMER ? (dto.customerId ?? null) : null,
        supplierId:
          dto.type === CreditType.SUPPLIER ? (dto.supplierId ?? null) : null,
        tenantId,
      },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        supplier: { select: { id: true, name: true, phone: true } },
      },
    });
  }

  async listCredits(
    tenantId: string,
    type?: CreditType,
    status?: CreditStatus,
  ) {
    return this.prisma.creditRecord.findMany({
      where: {
        tenantId,
        ...(type && { type }),
        ...(status && { status }),
      },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        supplier: { select: { id: true, name: true, phone: true } },
        creditPayments: {
          orderBy: { date: 'desc' },
        },
      },
      orderBy: { date: 'desc' },
    });
  }

  /**
   * Groups credit records into individual Customer / Vendor ledgers with
   * total credit/payable, total paid, remaining balance, entries, and
   * consolidated payment history (grouping split FIFO allocations by settlementId).
   */
  async getLedgers(
    tenantId: string,
    type?: CreditType,
  ): Promise<LedgerPartySummary[]> {
    const records = await this.prisma.creditRecord.findMany({
      where: {
        tenantId,
        ...(type && { type }),
      },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        supplier: { select: { id: true, name: true, phone: true } },
        creditPayments: {
          orderBy: { date: 'desc' },
        },
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    });

    const map = new Map<
      string,
      LedgerPartySummary & {
        _paymentGroups: Map<string, ConsolidatedPaymentHistoryItem>;
      }
    >();

    for (const r of records) {
      const displayName =
        r.type === CreditType.CUSTOMER
          ? (r.customer?.name ?? r.personName ?? 'Unknown Customer')
          : (r.supplier?.name ?? r.personName ?? 'Unknown Vendor');

      const displayPhone =
        r.type === CreditType.CUSTOMER
          ? (r.customer?.phone ?? null)
          : (r.supplier?.phone ?? null);

      const partyKey =
        r.type === CreditType.CUSTOMER && r.customerId
          ? `CUSTOMER:${r.customerId}`
          : r.type === CreditType.SUPPLIER && r.supplierId
            ? `SUPPLIER:${r.supplierId}`
            : `${r.type}:NAME:${displayName.trim().toLowerCase()}`;

      let ledger = map.get(partyKey);
      if (!ledger) {
        ledger = {
          partyKey,
          type: r.type,
          name: displayName,
          phone: displayPhone,
          customerId: r.customerId,
          supplierId: r.supplierId,
          totalAmount: 0,
          totalPaid: 0,
          remainingBalance: 0,
          entriesCount: 0,
          pendingCount: 0,
          lastActivityDate: r.date.toISOString(),
          entries: [],
          paymentHistory: [],
          _paymentGroups: new Map(),
        };
        map.set(partyKey, ledger);
      }

      ledger.totalAmount =
        Math.round((ledger.totalAmount + Number(r.amount)) * 100) / 100;
      ledger.totalPaid =
        Math.round((ledger.totalPaid + Number(r.paidAmount)) * 100) / 100;
      ledger.entriesCount += 1;
      if (r.status === CreditStatus.PENDING && Number(r.dueAmount) > 0) {
        ledger.pendingCount += 1;
      }

      const entryDate = r.date.toISOString();
      if (entryDate > ledger.lastActivityDate) {
        ledger.lastActivityDate = entryDate;
      }

      ledger.entries.push(r);

      for (const p of r.creditPayments) {
        const payDate = p.date.toISOString();
        if (payDate > ledger.lastActivityDate) {
          ledger.lastActivityDate = payDate;
        }

        const groupKey = p.settlementId ?? p.id;
        const existingGroup = ledger._paymentGroups.get(groupKey);
        const payAmt = Number(p.amount);
        const allocation: PaymentAllocationItem = {
          creditRecordId: r.id,
          entryDescription: r.description,
          amount: payAmt,
        };

        if (existingGroup) {
          existingGroup.amount =
            Math.round((existingGroup.amount + payAmt) * 100) / 100;
          existingGroup.allocations.push(allocation);
          if (existingGroup.allocations.length > 1) {
            existingGroup.entryDescription = `Settled across ${existingGroup.allocations.length} entries`;
          }
        } else {
          const refSource = p.settlementId ?? p.id;
          ledger._paymentGroups.set(groupKey, {
            id: groupKey,
            settlementId: p.settlementId ?? null,
            transactionRef: `PAY-${refSource.slice(0, 8).toUpperCase()}`,
            creditRecordId: r.id,
            entryDescription: r.description,
            amount: payAmt,
            paymentMethod: p.paymentMethod ?? null,
            notes: p.notes ?? null,
            date: payDate,
            allocations: [allocation],
          });
        }
      }
    }

    const result: LedgerPartySummary[] = [];
    for (const ledger of map.values()) {
      const paymentHistory = Array.from(ledger._paymentGroups.values()).sort(
        (a, b) => (a.date < b.date ? 1 : -1),
      );
      const remainingBalance = Math.max(
        0,
        Math.round((ledger.totalAmount - ledger.totalPaid) * 100) / 100,
      );

      result.push({
        partyKey: ledger.partyKey,
        type: ledger.type,
        name: ledger.name,
        phone: ledger.phone,
        customerId: ledger.customerId,
        supplierId: ledger.supplierId,
        totalAmount: ledger.totalAmount,
        totalPaid: ledger.totalPaid,
        remainingBalance,
        entriesCount: ledger.entriesCount,
        pendingCount: ledger.pendingCount,
        lastActivityDate: ledger.lastActivityDate,
        entries: ledger.entries,
        paymentHistory,
      });
    }

    // Sort: parties with remaining balance first, then by most recent activity
    return result.sort((a, b) => {
      if (b.remainingBalance > 0 && a.remainingBalance <= 0) return 1;
      if (a.remainingBalance > 0 && b.remainingBalance <= 0) return -1;
      return b.lastActivityDate.localeCompare(a.lastActivityDate);
    });
  }

  /**
   * Bulk/partial settlement across all pending entries for a specific Customer or Vendor
   * in oldest-first (FIFO) order inside a single atomic transaction with row-level locks.
   */
  async settleLedger(dto: SettleLedgerDto, tenantId: string) {
    if (!dto.customerId && !dto.supplierId && !dto.personName?.trim()) {
      throw new BadRequestException(
        'Provide customerId, supplierId, or personName to settle a ledger',
      );
    }

    if (!Number.isFinite(dto.amount) || dto.amount <= 0) {
      throw new BadRequestException('Payment amount must be greater than zero');
    }

    const where: Prisma.CreditRecordWhereInput = {
      tenantId,
      type: dto.type,
      status: CreditStatus.PENDING,
      dueAmount: { gt: 0 },
    };

    if (dto.type === CreditType.CUSTOMER && dto.customerId) {
      where.customerId = dto.customerId;
    } else if (dto.type === CreditType.SUPPLIER && dto.supplierId) {
      where.supplierId = dto.supplierId;
    } else if (dto.personName?.trim()) {
      where.customerId = null;
      where.supplierId = null;
      where.personName = {
        equals: dto.personName.trim(),
        mode: 'insensitive',
      };
    }

    const paymentDate = dto.date ? new Date(dto.date) : new Date();
    const settlementId = randomUUID();

    return this.prisma.$transaction(async (tx) => {
      // Lock matching pending rows FOR UPDATE to prevent concurrent overpayment races
      if (dto.type === CreditType.CUSTOMER && dto.customerId) {
        await tx.$executeRaw`
          SELECT id FROM credit_records
          WHERE tenant_id = ${tenantId}::uuid
            AND type = 'CUSTOMER'::"CreditType"
            AND customer_id = ${dto.customerId}::uuid
            AND status = 'PENDING'::"CreditStatus"
            AND due_amount > 0
          FOR UPDATE
        `;
      } else if (dto.type === CreditType.SUPPLIER && dto.supplierId) {
        await tx.$executeRaw`
          SELECT id FROM credit_records
          WHERE tenant_id = ${tenantId}::uuid
            AND type = 'SUPPLIER'::"CreditType"
            AND supplier_id = ${dto.supplierId}::uuid
            AND status = 'PENDING'::"CreditStatus"
            AND due_amount > 0
          FOR UPDATE
        `;
      } else if (dto.personName?.trim()) {
        const cleanName = dto.personName.trim();
        await tx.$executeRaw`
          SELECT id FROM credit_records
          WHERE tenant_id = ${tenantId}::uuid
            AND type = ${dto.type}::"CreditType"
            AND customer_id IS NULL
            AND supplier_id IS NULL
            AND LOWER(person_name) = LOWER(${cleanName})
            AND status = 'PENDING'::"CreditStatus"
            AND due_amount > 0
          FOR UPDATE
        `;
      }

      const pendingRecords = await tx.creditRecord.findMany({
        where,
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
      });

      if (pendingRecords.length === 0) {
        throw new NotFoundException(
          'No pending credit entries found for this party',
        );
      }

      const totalDue =
        Math.round(
          pendingRecords.reduce((sum, r) => sum + Number(r.dueAmount), 0) * 100,
        ) / 100;

      if (dto.amount > totalDue + 0.01) {
        throw new BadRequestException(
          `Payment exceeds total remaining balance: ₨ ${totalDue.toLocaleString('en-PK')}`,
        );
      }

      let remainingToAllocate = Math.round(dto.amount * 100) / 100;
      const settledEntries: {
        creditRecordId: string;
        appliedAmount: number;
        newDue: number;
        status: CreditStatus;
      }[] = [];

      for (const rec of pendingRecords) {
        if (remainingToAllocate <= 0.001) break;

        const recDue = Number(rec.dueAmount);
        const applied =
          Math.round(Math.min(remainingToAllocate, recDue) * 100) / 100;
        const newPaid =
          Math.round((Number(rec.paidAmount) + applied) * 100) / 100;
        const newDue = Math.max(
          0,
          Math.round((Number(rec.amount) - newPaid) * 100) / 100,
        );
        const newStatus =
          newDue <= 0 ? CreditStatus.PAID : CreditStatus.PENDING;

        await tx.creditRecord.update({
          where: { id: rec.id },
          data: {
            paidAmount: newPaid,
            dueAmount: newDue,
            status: newStatus,
          },
        });

        await tx.creditPayment.create({
          data: {
            creditRecordId: rec.id,
            settlementId,
            amount: applied,
            paymentMethod: dto.paymentMethod ?? 'cash',
            notes: dto.notes?.trim() || null,
            date: paymentDate,
            tenantId,
          },
        });

        settledEntries.push({
          creditRecordId: rec.id,
          appliedAmount: applied,
          newDue,
          status: newStatus,
        });

        remainingToAllocate =
          Math.round((remainingToAllocate - applied) * 100) / 100;
      }

      return {
        settlementId,
        transactionRef: `PAY-${settlementId.slice(0, 8).toUpperCase()}`,
        settledAmount: dto.amount,
        previousBalance: totalDue,
        remainingBalance: Math.max(
          0,
          Math.round((totalDue - dto.amount) * 100) / 100,
        ),
        settledEntries,
      };
    });
  }

  async recordPayment(id: string, dto: RecordPaymentDto, tenantId: string) {
    if (!Number.isFinite(dto.amount) || dto.amount <= 0) {
      throw new BadRequestException('Payment amount must be greater than zero');
    }

    const settlementId = randomUUID();

    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        SELECT id FROM credit_records
        WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid
        FOR UPDATE
      `;

      const record = await tx.creditRecord.findFirst({
        where: { id, tenantId },
      });

      if (!record) {
        throw new NotFoundException('Credit record not found');
      }

      const currentPaid = Number(record.paidAmount);
      const totalAmount = Number(record.amount);
      const remainingDue =
        Math.round((totalAmount - currentPaid) * 100) / 100;

      if (dto.amount > remainingDue + 0.01) {
        throw new BadRequestException(
          `Payment exceeds remaining due amount: ₨ ${remainingDue.toFixed(2)}`,
        );
      }

      const newPaid = Math.round((currentPaid + dto.amount) * 100) / 100;
      const newDue = Math.max(
        0,
        Math.round((totalAmount - newPaid) * 100) / 100,
      );
      const newStatus =
        newDue <= 0 ? CreditStatus.PAID : CreditStatus.PENDING;

      const updatedRecord = await tx.creditRecord.update({
        where: { id },
        data: {
          paidAmount: newPaid,
          dueAmount: newDue,
          status: newStatus,
        },
        include: {
          customer: { select: { id: true, name: true, phone: true } },
          supplier: { select: { id: true, name: true, phone: true } },
        },
      });

      await tx.creditPayment.create({
        data: {
          creditRecordId: id,
          settlementId,
          amount: dto.amount,
          paymentMethod: dto.paymentMethod ?? 'cash',
          notes: dto.notes?.trim() || null,
          tenantId,
        },
      });

      return updatedRecord;
    });
  }

  async deleteCredit(id: string, tenantId: string) {
    const record = await this.prisma.creditRecord.findFirst({
      where: { id, tenantId },
    });

    if (!record) {
      throw new NotFoundException('Credit record not found');
    }

    return this.prisma.creditRecord.delete({
      where: { id },
    });
  }
}
