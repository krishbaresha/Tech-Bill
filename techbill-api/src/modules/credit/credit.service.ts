import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateCreditDto } from './dto/create-credit.dto';
import { RecordPaymentDto } from './dto/record-payment.dto';
import { SettleLedgerDto } from './dto/settle-ledger.dto';
import { CreditType, CreditStatus, Prisma } from '@prisma/client';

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
  paymentHistory: {
    id: string;
    creditRecordId: string;
    entryDescription: string | null;
    amount: number;
    paymentMethod: string | null;
    notes: string | null;
    date: string;
  }[];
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
   * total credit/payable, total paid, remaining balance, entries, and payment history.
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

    const map = new Map<string, LedgerPartySummary>();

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
        };
        map.set(partyKey, ledger);
      }

      ledger.totalAmount += Number(r.amount);
      ledger.totalPaid += Number(r.paidAmount);
      ledger.remainingBalance += Number(r.dueAmount);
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
        ledger.paymentHistory.push({
          id: p.id,
          creditRecordId: r.id,
          entryDescription: r.description,
          amount: Number(p.amount),
          paymentMethod: p.paymentMethod ?? null,
          notes: p.notes ?? null,
          date: payDate,
        });
      }
    }

    const result = Array.from(map.values());
    for (const ledger of result) {
      ledger.paymentHistory.sort((a, b) => (a.date < b.date ? 1 : -1));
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
   * in oldest-first (FIFO) order inside a single atomic transaction.
   */
  async settleLedger(dto: SettleLedgerDto, tenantId: string) {
    if (!dto.customerId && !dto.supplierId && !dto.personName?.trim()) {
      throw new BadRequestException(
        'Provide customerId, supplierId, or personName to settle a ledger',
      );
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
      where.personName = {
        equals: dto.personName.trim(),
        mode: 'insensitive',
      };
    }

    const paymentDate = dto.date ? new Date(dto.date) : new Date();

    return this.prisma.$transaction(async (tx) => {
      const pendingRecords = await tx.creditRecord.findMany({
        where,
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
      });

      if (pendingRecords.length === 0) {
        throw new NotFoundException('No pending credit entries found for this party');
      }

      const totalDue = pendingRecords.reduce(
        (sum, r) => sum + Number(r.dueAmount),
        0,
      );

      if (dto.amount > totalDue + 0.01) {
        throw new BadRequestException(
          `Payment exceeds total remaining balance: ₨ ${totalDue.toLocaleString('en-PK')}`,
        );
      }

      let remainingToAllocate = dto.amount;
      const settledEntries: {
        creditRecordId: string;
        appliedAmount: number;
        newDue: number;
        status: CreditStatus;
      }[] = [];

      for (const rec of pendingRecords) {
        if (remainingToAllocate <= 0.001) break;

        const recDue = Number(rec.dueAmount);
        const applied = Math.min(remainingToAllocate, recDue);
        const newPaid = Math.round((Number(rec.paidAmount) + applied) * 100) / 100;
        const newDue = Math.max(0, Math.round((Number(rec.amount) - newPaid) * 100) / 100);
        const newStatus = newDue <= 0 ? CreditStatus.PAID : CreditStatus.PENDING;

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

        remainingToAllocate = Math.round((remainingToAllocate - applied) * 100) / 100;
      }

      return {
        settledAmount: dto.amount,
        previousBalance: totalDue,
        remainingBalance: Math.max(0, Math.round((totalDue - dto.amount) * 100) / 100),
        settledEntries,
      };
    });
  }

  async recordPayment(id: string, dto: RecordPaymentDto, tenantId: string) {
    const record = await this.prisma.creditRecord.findFirst({
      where: { id, tenantId },
    });

    if (!record) {
      throw new NotFoundException('Credit record not found');
    }

    const currentPaid = Number(record.paidAmount);
    const totalAmount = Number(record.amount);
    const newPaid = currentPaid + dto.amount;

    if (newPaid > totalAmount + 0.01) {
      throw new BadRequestException(
        `Payment exceeds remaining due amount: ₨ ${(totalAmount - currentPaid).toFixed(2)}`,
      );
    }

    const newDue = Math.max(0, totalAmount - newPaid);
    const newStatus = newDue <= 0 ? CreditStatus.PAID : CreditStatus.PENDING;

    const [updatedRecord] = await this.prisma.$transaction([
      this.prisma.creditRecord.update({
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
      }),
      this.prisma.creditPayment.create({
        data: {
          creditRecordId: id,
          amount: dto.amount,
          paymentMethod: dto.paymentMethod ?? 'cash',
          notes: dto.notes?.trim() || null,
          tenantId,
        },
      }),
    ]);

    return updatedRecord;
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
