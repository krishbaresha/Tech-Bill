import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Search,
  Trash2,
  X,
  Wallet,
  TrendingUp,
  TrendingDown,
  Users,
  History,
  FileText,
  CheckCircle2,
  ArrowRight,
} from 'lucide-react';
import { api } from '../../api/client';
import { useToastStore } from '../../store/toast.store';
import gsap from 'gsap';

const formatPKR = (n: number) => `₨ ${Number(n || 0).toLocaleString('en-PK')}`;

interface PartyRef {
  id: string;
  name: string;
  phone?: string | null;
}

interface CreditPaymentItem {
  id: string;
  settlementId: string | null;
  transactionRef: string;
  creditRecordId: string;
  entryDescription: string | null;
  amount: number;
  paymentMethod: string | null;
  notes: string | null;
  date: string;
  allocations?: { creditRecordId: string; entryDescription: string | null; amount: number }[];
}

interface CreditRecord {
  id: string;
  type: 'CUSTOMER' | 'SUPPLIER';
  status: 'PENDING' | 'PAID';
  amount: number;
  paidAmount: number;
  dueAmount: number;
  description: string | null;
  date: string;
  personName: string | null;
  customerId: string | null;
  supplierId: string | null;
  createdAt: string;
  customer?: PartyRef | null;
  supplier?: PartyRef | null;
}

interface LedgerPartySummary {
  partyKey: string;
  type: 'CUSTOMER' | 'SUPPLIER';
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
  entries: CreditRecord[];
  paymentHistory: CreditPaymentItem[];
}

const inputCls =
  'w-full bg-stitch-surface-container-high/50 border border-white/10 rounded-lg px-3 py-2 text-sm text-stitch-on-surface outline-none focus:border-stitch-primary/50 transition-colors placeholder:text-stitch-on-surface-variant/40';
const labelCls =
  'block text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider mb-1';

export default function CreditPage() {
  const toast = useToastStore();
  const [ledgers, setLedgers] = useState<LedgerPartySummary[]>([]);
  const [customers, setCustomers] = useState<PartyRef[]>([]);
  const [suppliers, setSuppliers] = useState<PartyRef[]>([]);

  const [tab, setTab] = useState<'CUSTOMER' | 'SUPPLIER'>('CUSTOMER');
  const [viewMode, setViewMode] = useState<'LEDGERS' | 'ENTRIES'>('LEDGERS');
  const [statusFilter, setStatusFilter] = useState<'PENDING' | 'PAID' | 'ALL'>('PENDING');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [dataLoading, setDataLoading] = useState(true);

  // Modals / Drawers
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedPartyKey, setSelectedPartyKey] = useState<string | null>(null);
  const [ledgerSubTab, setLedgerSubTab] = useState<'ENTRIES' | 'PAYMENTS'>('ENTRIES');
  const [settleParty, setSettleParty] = useState<LedgerPartySummary | null>(null);

  // Add entry form
  const [addForm, setAddForm] = useState({
    type: 'CUSTOMER' as 'CUSTOMER' | 'SUPPLIER',
    selectedPartyId: '',
    personName: '',
    amount: '',
    description: '',
    date: new Date().toISOString().slice(0, 10),
  });

  // Settle payment form
  const [settleForm, setSettleForm] = useState({
    amount: '',
    paymentMethod: 'cash',
    notes: '',
  });

  const containerRef = useRef<HTMLDivElement>(null);
  const settlingRef = useRef(false);

  const fetchLedgers = async () => {
    try {
      const res = await api.get<LedgerPartySummary[]>('/credit/ledgers');
      setLedgers(res.data);
    } catch {
      toast.error('Failed to load credit ledgers');
    }
  };

  const fetchParties = async () => {
    const [custRes, supRes] = await Promise.allSettled([
      api.get<PartyRef[]>('/sales/customers'),
      api.get<PartyRef[]>('/suppliers'),
    ]);
    if (custRes.status === 'fulfilled') {
      const list = Array.isArray(custRes.value.data) ? custRes.value.data : [];
      setCustomers(list);
    }
    if (supRes.status === 'fulfilled') {
      const list = Array.isArray(supRes.value.data) ? supRes.value.data : [];
      setSuppliers(list);
    }
  };

  useEffect(() => {
    void (async () => {
      setDataLoading(true);
      await Promise.all([fetchLedgers(), fetchParties()]);
      setDataLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (containerRef.current && !dataLoading) {
      const els = containerRef.current.querySelectorAll('.glass-card');
      gsap.killTweensOf(els);
      gsap.fromTo(
        els,
        { opacity: 0, y: 10 },
        { opacity: 1, y: 0, duration: 0.3, stagger: 0.05, ease: 'power3.out', overwrite: true },
      );
    }
  }, [dataLoading]);

  const activeParty = useMemo(
    () => ledgers.find((l) => l.partyKey === selectedPartyKey) ?? null,
    [ledgers, selectedPartyKey],
  );

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const partyList = addForm.type === 'CUSTOMER' ? customers : suppliers;
      const chosen = partyList.find((p) => p.id === addForm.selectedPartyId);
      const payload = {
        type: addForm.type,
        amount: parseFloat(addForm.amount),
        description: addForm.description.trim() || undefined,
        date: addForm.date,
        ...(addForm.type === 'CUSTOMER' && chosen
          ? { customerId: chosen.id, personName: chosen.name }
          : addForm.type === 'SUPPLIER' && chosen
            ? { supplierId: chosen.id, personName: chosen.name }
            : { personName: addForm.personName.trim() || undefined }),
      };

      await api.post('/credit', payload);
      toast.success('Credit entry added to ledger');
      setShowAddModal(false);
      setAddForm({
        type: tab,
        selectedPartyId: '',
        personName: '',
        amount: '',
        description: '',
        date: new Date().toISOString().slice(0, 10),
      });
      await fetchLedgers();
    } catch (err: any) {
      toast.error(err.response?.data?.message ?? 'Failed to add credit record');
    } finally {
      setLoading(false);
    }
  };

  const handleSettleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleParty || settlingRef.current) return;
    const amt = parseFloat(settleForm.amount);
    if (!amt || amt <= 0) return;

    settlingRef.current = true;
    setLoading(true);
    try {
      const res = await api.post<{
        transactionRef?: string;
        settledAmount: number;
        remainingBalance: number;
        settledEntries: { creditRecordId: string }[];
      }>('/credit/settle', {
        type: settleParty.type,
        ...(settleParty.customerId ? { customerId: settleParty.customerId } : {}),
        ...(settleParty.supplierId ? { supplierId: settleParty.supplierId } : {}),
        ...(!settleParty.customerId && !settleParty.supplierId
          ? { personName: settleParty.name }
          : {}),
        amount: amt,
        paymentMethod: settleForm.paymentMethod,
        notes: settleForm.notes.trim() || undefined,
      });

      toast.success(
        `Settled ${formatPKR(res.data.settledAmount)} (${res.data.transactionRef ?? 'Recorded'}). Remaining: ${formatPKR(res.data.remainingBalance)}`,
      );
      setSettleParty(null);
      setSettleForm({ amount: '', paymentMethod: 'cash', notes: '' });
      await fetchLedgers();
    } catch (err: any) {
      toast.error(err.response?.data?.message ?? 'Failed to settle payment');
    } finally {
      settlingRef.current = false;
      setLoading(false);
    }
  };

  const handleDeleteEntry = async (id: string) => {
    if (!confirm('Are you sure you want to delete this credit entry?')) return;
    try {
      await api.delete(`/credit/${id}`);
      toast.success('Credit entry deleted');
      await fetchLedgers();
    } catch {
      toast.error('Failed to delete credit entry');
    }
  };

  const openSettleModal = (party: LedgerPartySummary) => {
    setSettleForm({
      amount: '',
      paymentMethod: 'cash',
      notes: '',
    });
    setSettleParty(party);
  };

  const q = search.trim().toLowerCase();

  const filteredLedgers = useMemo(() => {
    return ledgers.filter((l) => {
      if (l.type !== tab) return false;
      if (statusFilter === 'PENDING' && l.remainingBalance <= 0) return false;
      if (statusFilter === 'PAID' && l.remainingBalance > 0) return false;
      if (!q) return true;
      return (
        l.name.toLowerCase().includes(q) ||
        (l.phone ?? '').toLowerCase().includes(q) ||
        l.entries.some((e) => (e.description ?? '').toLowerCase().includes(q))
      );
    });
  }, [ledgers, tab, statusFilter, q]);

  const flatEntries = useMemo(() => {
    return ledgers
      .filter((l) => l.type === tab)
      .flatMap((l) =>
        l.entries.map((e) => ({ ...e, partyName: l.name, partyPhone: l.phone, partyLedger: l })),
      )
      .filter((e) => {
        if (statusFilter !== 'ALL' && e.status !== statusFilter) return false;
        if (!q) return true;
        return (
          e.partyName.toLowerCase().includes(q) ||
          (e.partyPhone ?? '').toLowerCase().includes(q) ||
          (e.description ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [ledgers, tab, statusFilter, q]);

  // Global summary KPIs
  const customerReceivables = useMemo(
    () => ledgers.filter((l) => l.type === 'CUSTOMER').reduce((s, l) => s + l.remainingBalance, 0),
    [ledgers],
  );
  const supplierPayables = useMemo(
    () => ledgers.filter((l) => l.type === 'SUPPLIER').reduce((s, l) => s + l.remainingBalance, 0),
    [ledgers],
  );
  const activeTabTotals = useMemo(() => {
    const list = ledgers.filter((l) => l.type === tab);
    return {
      total: list.reduce((s, l) => s + l.totalAmount, 0),
      paid: list.reduce((s, l) => s + l.totalPaid, 0),
      remaining: list.reduce((s, l) => s + l.remainingBalance, 0),
      parties: list.filter((l) => l.remainingBalance > 0).length,
    };
  }, [ledgers, tab]);

  const isCustomerTab = tab === 'CUSTOMER';

  return (
    <div ref={containerRef} className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-stitch-primary/10 flex items-center justify-center shrink-0">
            <Wallet size={20} className="text-stitch-primary" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-stitch-on-surface font-space">
              Credit &amp; Vendor Ledgers
            </h1>
            <p className="text-xs text-stitch-on-surface-variant">
              Individual Customer Khata &amp; Vendor Payables with auto-deducting partial settlements
            </p>
          </div>
        </div>
        <button
          onClick={() => {
            setAddForm({
              type: tab,
              selectedPartyId: '',
              personName: '',
              amount: '',
              description: '',
              date: new Date().toISOString().slice(0, 10),
            });
            setShowAddModal(true);
          }}
          className="flex items-center gap-1.5 px-4 py-2 bg-stitch-primary text-stitch-on-primary text-sm font-bold rounded-lg hover:bg-stitch-primary/90 transition-all active:scale-95 shrink-0 self-start sm:self-auto"
        >
          <Plus size={14} /> Add {isCustomerTab ? 'Customer Credit' : 'Vendor Payable'}
        </button>
      </div>

      {/* Top Receivables / Payables Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-card rounded-xl p-4 overflow-hidden relative border border-white/5 bg-white/[0.01]">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-stitch-tertiary/60" />
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider">
                Customer Receivables
              </p>
              <p className="text-2xl font-bold font-space mt-1 text-stitch-tertiary tabular-nums">
                {formatPKR(customerReceivables)}
              </p>
            </div>
            <div className="w-10 h-10 rounded-lg bg-stitch-tertiary/10 flex items-center justify-center">
              <TrendingUp size={20} className="text-stitch-tertiary" />
            </div>
          </div>
        </div>

        <div className="glass-card rounded-xl p-4 overflow-hidden relative border border-white/5 bg-white/[0.01]">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-stitch-error/60" />
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider">
                Vendor Payables
              </p>
              <p className="text-2xl font-bold font-space mt-1 text-stitch-error tabular-nums">
                {formatPKR(supplierPayables)}
              </p>
            </div>
            <div className="w-10 h-10 rounded-lg bg-stitch-error/10 flex items-center justify-center">
              <TrendingDown size={20} className="text-stitch-error" />
            </div>
          </div>
        </div>

        <div className="glass-card rounded-xl p-4 overflow-hidden relative border border-white/5 bg-white/[0.01]">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-emerald-500/60" />
          <div>
            <p className="text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider">
              {isCustomerTab ? 'Collected (Customer)' : 'Paid to Vendors'}
            </p>
            <p className="text-2xl font-bold font-space mt-1 text-emerald-400 tabular-nums">
              {formatPKR(activeTabTotals.paid)}
            </p>
            <p className="text-[11px] text-stitch-on-surface-variant mt-0.5">
              Out of {formatPKR(activeTabTotals.total)} total
            </p>
          </div>
        </div>

        <div className="glass-card rounded-xl p-4 overflow-hidden relative border border-white/5 bg-white/[0.01]">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-stitch-primary/60" />
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider">
                Active {isCustomerTab ? 'Customers' : 'Vendors'}
              </p>
              <p className="text-2xl font-bold font-space mt-1 text-white tabular-nums">
                {activeTabTotals.parties}
              </p>
              <p className="text-[11px] text-stitch-on-surface-variant mt-0.5">
                With pending balance
              </p>
            </div>
            <div className="w-10 h-10 rounded-lg bg-stitch-primary/10 flex items-center justify-center">
              <Users size={20} className="text-stitch-primary" />
            </div>
          </div>
        </div>
      </div>

      {/* Tabs & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/5 pb-3">
        <div className="flex flex-wrap gap-2">
          {(['CUSTOMER', 'SUPPLIER'] as const).map((t) => (
            <button
              key={t}
              onClick={() => {
                setTab(t);
                setSearch('');
                setSelectedPartyKey(null);
              }}
              className={`px-4 py-2 text-sm font-semibold rounded-lg transition-all ${
                tab === t
                  ? 'bg-stitch-primary text-stitch-on-primary shadow'
                  : 'bg-white/5 text-stitch-on-surface-variant hover:bg-white/10 hover:text-white'
              }`}
            >
              {t === 'CUSTOMER' ? 'Customer Credit Ledger' : 'Vendor Credit Ledger'}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Search */}
          <div className="relative w-full sm:w-64">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-stitch-on-surface-variant pointer-events-none"
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${isCustomerTab ? 'customer' : 'vendor'} or note…`}
              className="w-full bg-white/5 border border-white/10 rounded-lg pl-9 pr-3 py-2 text-sm text-stitch-on-surface outline-none focus:border-stitch-primary/50 transition-colors placeholder:text-stitch-on-surface-variant/40"
            />
          </div>

          {/* View Mode */}
          <div className="flex bg-white/5 p-1 rounded-lg border border-white/10">
            <button
              onClick={() => setViewMode('LEDGERS')}
              className={`px-3 py-1 text-xs font-bold rounded-md transition-all ${
                viewMode === 'LEDGERS'
                  ? 'bg-white/15 text-white'
                  : 'text-stitch-on-surface-variant hover:text-white'
              }`}
            >
              Party Ledgers
            </button>
            <button
              onClick={() => setViewMode('ENTRIES')}
              className={`px-3 py-1 text-xs font-bold rounded-md transition-all ${
                viewMode === 'ENTRIES'
                  ? 'bg-white/15 text-white'
                  : 'text-stitch-on-surface-variant hover:text-white'
              }`}
            >
              All Entries
            </button>
          </div>

          {/* Status Filter */}
          <div className="flex bg-white/5 p-1 rounded-lg border border-white/10">
            {(['PENDING', 'PAID', 'ALL'] as const).map((sf) => (
              <button
                key={sf}
                onClick={() => setStatusFilter(sf)}
                className={`px-3 py-1 text-xs font-bold rounded-md transition-all ${
                  statusFilter === sf
                    ? 'bg-stitch-primary text-stitch-on-primary'
                    : 'text-stitch-on-surface-variant hover:text-white'
                }`}
              >
                {sf}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Content: Party Ledgers vs Flat Entries */}
      {viewMode === 'LEDGERS' ? (
        <div className="glass-card rounded-xl overflow-hidden border border-white/5">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-stitch-surface-container-high/50 border-b border-white/5">
                  <th className="px-4 py-3 text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider">
                    {isCustomerTab ? 'Customer' : 'Vendor / Supplier'}
                  </th>
                  <th className="px-4 py-3 text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider">
                    Entries
                  </th>
                  <th className="px-4 py-3 text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider">
                    {isCustomerTab ? 'Total Credit' : 'Total Payable'}
                  </th>
                  <th className="px-4 py-3 text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider">
                    {isCustomerTab ? 'Paid / Cleared' : 'Paid to Vendor'}
                  </th>
                  <th className="px-4 py-3 text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider">
                    Remaining Balance
                  </th>
                  <th className="px-4 py-3 text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider">
                    Payments
                  </th>
                  <th className="px-4 py-3 text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {dataLoading ? (
                  <tr>
                    <td colSpan={7} className="py-16 text-center">
                      <span className="w-6 h-6 border-2 border-stitch-primary/30 border-t-stitch-primary rounded-full animate-spin inline-block" />
                    </td>
                  </tr>
                ) : filteredLedgers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-16 text-center">
                      <Wallet size={32} className="mx-auto mb-2 text-stitch-on-surface-variant/30" />
                      <p className="text-sm text-stitch-on-surface-variant">
                        No {isCustomerTab ? 'customer' : 'vendor'} ledgers found
                      </p>
                    </td>
                  </tr>
                ) : (
                  filteredLedgers.map((party) => (
                    <tr
                      key={party.partyKey}
                      onClick={() => {
                        setLedgerSubTab('ENTRIES');
                        setSelectedPartyKey(party.partyKey);
                      }}
                      className="hover:bg-white/[0.03] transition-colors cursor-pointer"
                    >
                      <td className="px-4 py-3.5">
                        <p className="text-sm font-bold text-stitch-on-surface">{party.name}</p>
                        {party.phone && (
                          <p className="text-[11px] font-mono text-stitch-on-surface-variant">
                            {party.phone}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-stitch-on-surface-variant font-mono">
                        {party.entriesCount} total
                        {party.pendingCount > 0 && (
                          <span className="ml-1.5 text-amber-400">({party.pendingCount} pending)</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-sm font-bold font-mono text-white tabular-nums">
                        {formatPKR(party.totalAmount)}
                      </td>
                      <td className="px-4 py-3.5 text-sm font-semibold font-mono text-emerald-400 tabular-nums">
                        {formatPKR(party.totalPaid)}
                      </td>
                      <td className="px-4 py-3.5 text-sm font-bold font-mono tabular-nums">
                        <span
                          className={
                            party.remainingBalance > 0
                              ? isCustomerTab
                                ? 'text-stitch-tertiary'
                                : 'text-stitch-error'
                              : 'text-emerald-400'
                          }
                        >
                          {formatPKR(party.remainingBalance)}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-xs font-mono text-stitch-on-surface-variant">
                        {party.paymentHistory.length} recorded
                      </td>
                      <td
                        className="px-4 py-3.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-2">
                          {party.remainingBalance > 0 && (
                            <button
                              type="button"
                              onClick={() => openSettleModal(party)}
                              className="px-3 py-1.5 text-xs font-bold text-emerald-300 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 rounded-lg transition-colors"
                            >
                              {isCustomerTab ? 'Receive Payment' : 'Pay Vendor'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setLedgerSubTab('ENTRIES');
                              setSelectedPartyKey(party.partyKey);
                            }}
                            className="px-2.5 py-1.5 text-xs font-semibold text-stitch-primary bg-stitch-primary/10 hover:bg-stitch-primary/20 border border-stitch-primary/20 rounded-lg transition-colors inline-flex items-center gap-1"
                          >
                            Ledger <ArrowRight size={12} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="glass-card rounded-xl overflow-hidden border border-white/5">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-stitch-surface-container-high/50 border-b border-white/5">
                  <th className="px-4 py-3 text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider">Date</th>
                  <th className="px-4 py-3 text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider">
                    {isCustomerTab ? 'Customer' : 'Vendor'}
                  </th>
                  <th className="px-4 py-3 text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider">Description</th>
                  <th className="px-4 py-3 text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider">Total</th>
                  <th className="px-4 py-3 text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider">Paid</th>
                  <th className="px-4 py-3 text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider">Remaining</th>
                  <th className="px-4 py-3 text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider">Status</th>
                  <th className="px-4 py-3 text-[10px] font-bold text-stitch-on-surface-variant uppercase tracking-wider text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {flatEntries.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-16 text-center text-sm text-stitch-on-surface-variant">
                      No credit entries found
                    </td>
                  </tr>
                ) : (
                  flatEntries.map((r) => (
                    <tr key={r.id} className="hover:bg-white/[0.02] transition-colors">
                      <td className="px-4 py-3 text-sm text-stitch-on-surface-variant font-mono whitespace-nowrap">
                        {r.date ? new Date(r.date).toLocaleDateString('en-GB') : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-sm font-semibold text-stitch-on-surface">{r.partyName}</p>
                        {r.partyPhone && (
                          <p className="text-[11px] text-stitch-on-surface-variant">{r.partyPhone}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm text-stitch-on-surface-variant max-w-xs truncate" title={r.description || ''}>
                        {r.description || '—'}
                      </td>
                      <td className="px-4 py-3 text-sm font-bold font-mono text-white tabular-nums">
                        {formatPKR(Number(r.amount))}
                      </td>
                      <td className="px-4 py-3 text-sm font-semibold font-mono text-emerald-400 tabular-nums">
                        {formatPKR(Number(r.paidAmount))}
                      </td>
                      <td className="px-4 py-3 text-sm font-bold font-mono text-stitch-tertiary tabular-nums">
                        {formatPKR(Number(r.dueAmount))}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            r.status === 'PAID'
                              ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                              : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                          }`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {r.status === 'PENDING' && (
                            <button
                              type="button"
                              onClick={() => openSettleModal(r.partyLedger)}
                              className="px-2.5 py-1 text-xs font-bold text-emerald-400 hover:text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/20 rounded-lg transition-colors"
                            >
                              Settle
                            </button>
                          )}
                          <button
                            onClick={() => void handleDeleteEntry(r.id)}
                            title="Delete entry"
                            className="inline-flex items-center justify-center w-7 h-7 text-stitch-on-surface-variant hover:text-stitch-error hover:bg-stitch-error/10 border border-white/5 hover:border-stitch-error/20 rounded-lg transition-colors"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Individual Party Ledger Modal */}
      {activeParty && (
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-5"
          onClick={() => setSelectedPartyKey(null)}
        >
          <div
            className="glass-modal w-full max-w-3xl max-h-[90vh] rounded-2xl border border-white/10 bg-stitch-surface-container flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between bg-white/[0.02] shrink-0">
              <div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-stitch-primary/15 text-stitch-primary">
                    {activeParty.type === 'CUSTOMER' ? 'Customer Ledger' : 'Vendor Ledger'}
                  </span>
                  {activeParty.phone && (
                    <span className="text-xs font-mono text-stitch-on-surface-variant">
                      {activeParty.phone}
                    </span>
                  )}
                </div>
                <h2 className="text-lg font-bold text-white font-space mt-1">{activeParty.name}</h2>
              </div>
              <div className="flex items-center gap-2">
                {activeParty.remainingBalance > 0 && (
                  <button
                    type="button"
                    onClick={() => openSettleModal(activeParty)}
                    className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-bold text-xs transition-colors flex items-center gap-1.5"
                  >
                    <CheckCircle2 size={14} />
                    {activeParty.type === 'CUSTOMER' ? 'Receive Payment' : 'Pay Vendor'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedPartyKey(null)}
                  className="p-1.5 rounded-lg text-stitch-on-surface-variant hover:text-white hover:bg-white/10 transition-colors"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Summary Strip */}
            <div className="grid grid-cols-3 gap-3 p-4 border-b border-white/5 bg-white/[0.01] shrink-0">
              <div className="rounded-xl bg-white/[0.03] border border-white/5 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-stitch-on-surface-variant">
                  {activeParty.type === 'CUSTOMER' ? 'Total Credit' : 'Total Payable'}
                </p>
                <p className="text-lg font-bold font-mono text-white mt-0.5 tabular-nums">
                  {formatPKR(activeParty.totalAmount)}
                </p>
              </div>
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  {activeParty.type === 'CUSTOMER' ? 'Paid / Cleared' : 'Paid to Vendor'}
                </p>
                <p className="text-lg font-bold font-mono text-emerald-400 mt-0.5 tabular-nums">
                  {formatPKR(activeParty.totalPaid)}
                </p>
              </div>
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
                  Remaining Balance
                </p>
                <p className="text-lg font-bold font-mono text-amber-400 mt-0.5 tabular-nums">
                  {formatPKR(activeParty.remainingBalance)}
                </p>
              </div>
            </div>

            {/* Sub-tabs */}
            <div className="px-5 pt-3 flex gap-2 border-b border-white/5 shrink-0">
              <button
                type="button"
                onClick={() => setLedgerSubTab('ENTRIES')}
                className={`pb-2.5 px-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 ${
                  ledgerSubTab === 'ENTRIES'
                    ? 'border-stitch-primary text-stitch-primary'
                    : 'border-transparent text-stitch-on-surface-variant hover:text-white'
                }`}
              >
                <FileText size={13} /> Credit Entries ({activeParty.entries.length})
              </button>
              <button
                type="button"
                onClick={() => setLedgerSubTab('PAYMENTS')}
                className={`pb-2.5 px-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 ${
                  ledgerSubTab === 'PAYMENTS'
                    ? 'border-stitch-primary text-stitch-primary'
                    : 'border-transparent text-stitch-on-surface-variant hover:text-white'
                }`}
              >
                <History size={13} /> Payment History ({activeParty.paymentHistory.length})
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-5">
              {ledgerSubTab === 'ENTRIES' ? (
                <div className="space-y-2.5">
                  {activeParty.entries.map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono text-stitch-on-surface-variant">
                            {new Date(entry.date).toLocaleDateString('en-GB')}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              entry.status === 'PAID'
                                ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                            }`}
                          >
                            {entry.status}
                          </span>
                        </div>
                        <p className="text-sm font-medium text-white mt-1 truncate">
                          {entry.description || 'Credit Entry'}
                        </p>
                      </div>

                      <div className="flex items-center gap-4 text-right">
                        <div>
                          <p className="text-[10px] text-stitch-on-surface-variant uppercase">Total</p>
                          <p className="text-xs font-mono font-bold text-white tabular-nums">
                            {formatPKR(Number(entry.amount))}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-stitch-on-surface-variant uppercase">Paid</p>
                          <p className="text-xs font-mono font-semibold text-emerald-400 tabular-nums">
                            {formatPKR(Number(entry.paidAmount))}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-stitch-on-surface-variant uppercase">Due</p>
                          <p className="text-xs font-mono font-bold text-amber-400 tabular-nums">
                            {formatPKR(Number(entry.dueAmount))}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteEntry(entry.id)}
                          className="p-1.5 rounded-lg text-stitch-on-surface-variant hover:text-stitch-error hover:bg-stitch-error/10 transition-colors"
                          title="Delete entry"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : activeParty.paymentHistory.length === 0 ? (
                <div className="py-12 text-center text-sm text-stitch-on-surface-variant">
                  No payments recorded yet for {activeParty.name}.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {activeParty.paymentHistory.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-stitch-primary/15 text-stitch-primary font-mono text-[10px] font-bold">
                            {p.transactionRef || `PAY-${p.id.slice(0, 8).toUpperCase()}`}
                          </span>
                          <span className="text-xs font-mono text-stitch-on-surface-variant">
                            {new Date(p.date).toLocaleString('en-GB', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          {p.paymentMethod && (
                            <span className="px-2 py-0.5 rounded bg-white/10 text-[10px] font-bold uppercase text-stitch-on-surface">
                              {p.paymentMethod.replace(/_/g, ' ')}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-stitch-on-surface-variant mt-1">
                          Applied to: <span className="text-white">{p.entryDescription || 'Credit Entry'}</span>
                          {p.notes && <span className="italic text-stitch-on-surface-variant"> · &ldquo;{p.notes}&rdquo;</span>}
                        </p>
                        {p.allocations && p.allocations.length > 1 && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {p.allocations.map((a) => (
                              <span
                                key={a.creditRecordId}
                                className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] font-mono text-stitch-on-surface-variant"
                              >
                                {a.entryDescription || 'Entry'}: {formatPKR(a.amount)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <p className="text-sm font-bold font-mono text-emerald-400 tabular-nums shrink-0">
                        + {formatPKR(p.amount)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add Credit Entry Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleAddSubmit}
            className="glass-modal rounded-xl p-6 w-full max-w-md border border-white/10 space-y-4 animate-in zoom-in-95 duration-200"
          >
            <div className="flex items-center justify-between border-b border-white/5 pb-3">
              <h2 className="text-base font-bold text-white font-space">Add Credit Entry</h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-stitch-on-surface-variant hover:text-white transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className={labelCls}>Ledger Type</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['CUSTOMER', 'SUPPLIER'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() =>
                        setAddForm({ ...addForm, type: t, selectedPartyId: '', personName: '' })
                      }
                      className={`py-2 text-xs font-bold rounded-lg border transition-all ${
                        addForm.type === t
                          ? 'bg-stitch-primary text-stitch-on-primary border-stitch-primary'
                          : 'bg-white/5 text-stitch-on-surface-variant border-white/10 hover:text-white'
                      }`}
                    >
                      {t === 'CUSTOMER' ? 'Customer Credit' : 'Vendor Payable'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className={labelCls}>
                  Select Existing {addForm.type === 'CUSTOMER' ? 'Customer' : 'Vendor'} (Optional)
                </label>
                <select
                  value={addForm.selectedPartyId}
                  onChange={(e) => {
                    const id = e.target.value;
                    const list = addForm.type === 'CUSTOMER' ? customers : suppliers;
                    const match = list.find((p) => p.id === id);
                    setAddForm({
                      ...addForm,
                      selectedPartyId: id,
                      personName: match ? match.name : '',
                    });
                  }}
                  className={inputCls}
                >
                  <option value="">— Or type name below —</option>
                  {(addForm.type === 'CUSTOMER' ? customers : suppliers).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.phone ? `(${p.phone})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelCls}>
                  {addForm.type === 'CUSTOMER' ? 'Customer Name *' : 'Vendor / Supplier Name *'}
                </label>
                <input
                  type="text"
                  required
                  value={addForm.personName}
                  onChange={(e) =>
                    setAddForm({ ...addForm, selectedPartyId: '', personName: e.target.value })
                  }
                  placeholder={addForm.type === 'CUSTOMER' ? 'e.g. Hussain' : 'e.g. Tariq Electronics'}
                  className={inputCls}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Amount (₨) *</label>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="0.01"
                    value={addForm.amount}
                    onChange={(e) => setAddForm({ ...addForm, amount: e.target.value })}
                    placeholder="e.g. 100000"
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Date *</label>
                  <input
                    type="date"
                    required
                    value={addForm.date}
                    onChange={(e) => setAddForm({ ...addForm, date: e.target.value })}
                    className={inputCls}
                  />
                </div>
              </div>

              <div>
                <label className={labelCls}>Description / Notes</label>
                <input
                  type="text"
                  value={addForm.description}
                  onChange={(e) => setAddForm({ ...addForm, description: e.target.value })}
                  placeholder="e.g. Credit for Dell laptops batch"
                  className={inputCls}
                />
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="flex-1 py-2 text-sm text-stitch-on-surface-variant border border-white/10 rounded-lg hover:bg-white/5 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex-1 py-2 text-sm bg-stitch-primary text-stitch-on-primary font-bold rounded-lg hover:bg-stitch-primary/90 disabled:opacity-50 active:scale-95 transition-all"
              >
                {loading ? 'Adding…' : 'Add Entry'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Partial / Bulk Ledger Settlement Modal */}
      {settleParty && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
          <form
            onSubmit={handleSettleSubmit}
            className="glass-modal rounded-xl p-6 w-full max-w-md border border-white/10 space-y-4 animate-in zoom-in-95 duration-200"
          >
            <div className="flex items-center justify-between border-b border-white/5 pb-3">
              <div>
                <h2 className="text-base font-bold text-white font-space">
                  {settleParty.type === 'CUSTOMER'
                    ? 'Receive Customer Payment'
                    : 'Record Vendor Payment'}
                </h2>
                <p className="text-[11px] text-stitch-on-surface-variant">
                  Auto-deducts oldest pending entries first (FIFO)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSettleParty(null)}
                className="text-stitch-on-surface-variant hover:text-white transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-3.5 bg-white/5 rounded-xl border border-white/10 space-y-1.5">
              <p className="text-sm font-bold text-white">{settleParty.name}</p>
              <div className="flex justify-between text-xs text-stitch-on-surface-variant">
                <span>Total {settleParty.type === 'CUSTOMER' ? 'Credit' : 'Payable'}:</span>
                <span className="font-mono text-white">{formatPKR(settleParty.totalAmount)}</span>
              </div>
              <div className="flex justify-between text-xs text-stitch-on-surface-variant">
                <span>Already Paid:</span>
                <span className="font-mono text-emerald-400">{formatPKR(settleParty.totalPaid)}</span>
              </div>
              <div className="flex justify-between text-sm font-bold pt-1.5 border-t border-white/10">
                <span className="text-stitch-on-surface">Remaining Balance:</span>
                <span className="font-mono text-amber-400">
                  {formatPKR(settleParty.remainingBalance)}
                </span>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className={labelCls}>Payment Amount (₨) *</label>
                  <button
                    type="button"
                    onClick={() =>
                      setSettleForm({ ...settleForm, amount: String(settleParty.remainingBalance) })
                    }
                    className="text-[10px] font-bold text-stitch-primary hover:underline"
                  >
                    Pay Full ({formatPKR(settleParty.remainingBalance)})
                  </button>
                </div>
                <input
                  type="number"
                  required
                  min="0.01"
                  max={settleParty.remainingBalance}
                  step="0.01"
                  value={settleForm.amount}
                  onChange={(e) => setSettleForm({ ...settleForm, amount: e.target.value })}
                  placeholder="e.g. 25000"
                  className={`${inputCls} font-mono`}
                />
                {Number(settleForm.amount) > 0 &&
                  Number(settleForm.amount) <= settleParty.remainingBalance && (
                    <p className="text-[11px] text-emerald-400 mt-1 font-mono">
                      New Remaining Balance:{' '}
                      {formatPKR(settleParty.remainingBalance - Number(settleForm.amount))}
                    </p>
                  )}
              </div>

              <div>
                <label className={labelCls}>Payment Method</label>
                <select
                  value={settleForm.paymentMethod}
                  onChange={(e) => setSettleForm({ ...settleForm, paymentMethod: e.target.value })}
                  className={inputCls}
                >
                  <option value="cash">Cash</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="easypaisa">Easypaisa</option>
                  <option value="jazzcash">JazzCash</option>
                  <option value="card">Card</option>
                </select>
              </div>

              <div>
                <label className={labelCls}>Payment Note (Optional)</label>
                <input
                  type="text"
                  value={settleForm.notes}
                  onChange={(e) => setSettleForm({ ...settleForm, notes: e.target.value })}
                  placeholder="e.g. Partial installment received"
                  className={inputCls}
                />
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSettleParty(null)}
                className="flex-1 py-2 text-sm text-stitch-on-surface-variant border border-white/10 rounded-lg hover:bg-white/5 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex-1 py-2 text-sm bg-emerald-500 text-slate-950 font-bold rounded-lg hover:bg-emerald-400 disabled:opacity-50 active:scale-95 transition-all"
              >
                {loading ? 'Settling…' : 'Confirm Payment'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
