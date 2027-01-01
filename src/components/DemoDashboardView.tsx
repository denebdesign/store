import React, { useMemo, useState } from 'react';
import { ArrowLeft, Search, ShieldCheck } from 'lucide-react';
import { INITIAL_ORDERS } from '../data/mockStores';
import { Order, OrderStatus } from '../types';

interface DemoDashboardViewProps {
  onExit: () => void;
}

const STATUS_META: Record<OrderStatus, { label: string; badge: string }> = {
  new: { label: '신규', badge: 'bg-amber-100 text-amber-800 border-amber-200' },
  preparing: { label: '준비중', badge: 'bg-blue-100 text-blue-800 border-blue-200' },
  shipped: { label: '출고', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  cancelled: { label: '취소', badge: 'bg-stone-100 text-stone-500 border-stone-200' },
};

/**
 * Fully isolated, in-memory boss dashboard sample view.
 * NEVER reads from or writes to Firestore, and NEVER touches real customer/order data.
 */
export const DemoDashboardView: React.FC<DemoDashboardViewProps> = ({ onExit }) => {
  const [demoOrders, setDemoOrders] = useState<Order[]>(() =>
    INITIAL_ORDERS.map((o) => ({
      ...o,
      storeId: 'demo-sample-store',
    }))
  );
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const summary = useMemo(() => {
    const active = demoOrders.filter((o) => o.status !== 'cancelled');
    return {
      totalOrders: active.length,
      totalUnits: active.reduce((sum, o) => sum + o.totalUnits, 0),
      totalAmount: active.reduce((sum, o) => sum + o.totalAmount, 0),
      newCount: demoOrders.filter((o) => o.status === 'new').length,
      preparingCount: demoOrders.filter((o) => o.status === 'preparing').length,
      shippedCount: demoOrders.filter((o) => o.status === 'shipped').length,
    };
  }, [demoOrders]);

  const filteredOrders = useMemo(() => {
    return demoOrders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          o.customerName.toLowerCase().includes(q) ||
          o.phone.replace(/[^0-9]/g, '').includes(q.replace(/[^0-9]/g, '')) ||
          o.address.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [demoOrders, statusFilter, searchQuery]);

  const handleCycleStatus = (orderId: string, nextStatus: OrderStatus) => {
    setDemoOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, status: nextStatus } : o))
    );
  };

  return (
    <div className="min-h-screen w-full bg-stone-100 text-stone-900">
      {/* Clear Demo Isolation Banner */}
      <div className="bg-amber-400 text-stone-950 px-4 py-2 text-xs font-bold">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span className="truncate">체험용 가상 샘플 화면 (실제 DB와 완전히 분리되어 있습니다)</span>
          </div>
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1 px-2.5 py-1 bg-stone-900 text-white rounded-lg text-[11px] font-bold shrink-0"
            id="exit-demo-dashboard-btn"
          >
            <ArrowLeft className="w-3 h-3" />
            <span>돌아가기</span>
          </button>
        </div>
      </div>

      {/* Header */}
      <header className="bg-stone-900 text-white">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center justify-between gap-2">
          <div>
            <h1 className="text-base sm:text-lg font-black">샘플농장 (체험용)</h1>
            <p className="text-xs text-stone-400">상태 변경을 눌러보셔도 실제 데이터에는 반영되지 않습니다.</p>
          </div>
          <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-white/10 text-stone-200 border border-white/15 shrink-0">
            가상 데이터
          </span>
        </div>
      </header>

      <main className="max-w-4xl mx-auto p-3 sm:p-5 space-y-4">
        {/* KPI Summary */}
        <section className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-3 bg-stone-50 rounded-xl border border-stone-100">
              <div className="text-[11px] font-bold text-stone-500">신규</div>
              <div className="text-xl sm:text-2xl font-black text-amber-600">{summary.newCount}</div>
            </div>
            <div className="p-3 bg-stone-50 rounded-xl border border-stone-100">
              <div className="text-[11px] font-bold text-stone-500">준비중</div>
              <div className="text-xl sm:text-2xl font-black text-blue-600">{summary.preparingCount}</div>
            </div>
            <div className="p-3 bg-stone-50 rounded-xl border border-stone-100">
              <div className="text-[11px] font-bold text-stone-500">출고</div>
              <div className="text-xl sm:text-2xl font-black text-emerald-600">{summary.shippedCount}</div>
            </div>
          </div>

          <div className="pt-3 border-t border-stone-100 flex items-center justify-between text-sm">
            <span className="font-bold text-stone-500">샘플 총 주문금액 ({summary.totalOrders}건 · {summary.totalUnits}박스)</span>
            <span className="text-lg sm:text-xl font-black text-stone-900">
              {summary.totalAmount.toLocaleString()}원
            </span>
          </div>
        </section>

        {/* Order List */}
        <section className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h2 className="text-base font-black text-stone-900">가상 주문 목록</h2>
            <div className="relative w-full sm:w-56">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="이름 / 전화번호 검색"
                className="w-full pl-9 pr-3 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs"
              />
            </div>
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {(
              [
                { id: 'all', label: `전체 (${demoOrders.length})` },
                { id: 'new', label: `신규 (${summary.newCount})` },
                { id: 'preparing', label: `준비중 (${summary.preparingCount})` },
                { id: 'shipped', label: `출고 (${summary.shippedCount})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setStatusFilter(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition ${
                  statusFilter === t.id
                    ? 'bg-stone-900 text-white'
                    : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="space-y-2">
            {filteredOrders.map((order) => (
              <div
                key={order.id}
                className="p-3.5 rounded-xl border border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-[11px] font-bold text-stone-400">
                      #{order.orderNumber}
                    </span>
                    <span className="text-sm font-black text-stone-900">{order.customerName}</span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                        STATUS_META[order.status].badge
                      }`}
                    >
                      {STATUS_META[order.status].label}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-stone-700 mt-1">
                    {order.items.map((it) => `${it.productName} ${it.quantity}${it.unit}`).join(', ')} ·{' '}
                    {order.totalAmount.toLocaleString()}원
                  </p>
                  <p className="text-[11px] text-stone-500 mt-0.5 truncate">
                    {order.address} {order.detailAddress}
                  </p>
                </div>

                <select
                  value={order.status}
                  onChange={(e) => handleCycleStatus(order.id, e.target.value as OrderStatus)}
                  className="px-2.5 py-1.5 bg-stone-50 border border-stone-200 rounded-lg text-xs font-bold text-stone-800 shrink-0"
                  aria-label="주문 상태 변경"
                >
                  <option value="new">신규</option>
                  <option value="preparing">준비중</option>
                  <option value="shipped">출고</option>
                  <option value="cancelled">취소</option>
                </select>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
};
