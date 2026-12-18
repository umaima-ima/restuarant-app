import { useMemo } from 'react';
import { Download } from 'lucide-react';
import { useRestaurant } from '../../context/RestaurantContext';
import { exportSanitizedCsv } from '../../lib/api';
import { formatMoney } from '../../lib/format';

export function OverviewAnalyticsTab() {
  const {
    allOrders,
    payments,
    expenses,
    inventory,
    tables,
    menuItems,
    settings,
    pushToast,
  } = useRestaurant();

  const metrics = useMemo(() => {
    const validOrders = allOrders.filter(
      (o) => o.status !== 'cancelled' && o.status !== 'refunded',
    );
    const grossRevenueCents = validOrders.reduce((s, o) => s + o.totalCents, 0);
    const netCollectedCents = payments.reduce(
      (s, p) => s + (p.amountCents - p.refundedAmountCents),
      0,
    );
    const totalExpensesCents = expenses.reduce((s, e) => s + e.amountCents, 0);

    const itemCostMap = new Map(menuItems.map((m) => [m.id, m.costCents]));
    const estimatedCogsCents = validOrders.reduce(
      (sum, o) =>
        sum +
        o.items.reduce(
          (iSum, line) => iSum + (itemCostMap.get(line.menuItemId) ?? 0) * line.quantity,
          0,
        ),
      0,
    );

    const netOperatingCents =
      grossRevenueCents - estimatedCogsCents - totalExpensesCents;
    const avgTicketCents =
      validOrders.length > 0 ? Math.round(grossRevenueCents / validOrders.length) : 0;

    const byChannel = {
      dine_in: validOrders
        .filter((o) => o.orderType === 'dine_in')
        .reduce((s, o) => s + o.totalCents, 0),
      takeaway: validOrders
        .filter((o) => o.orderType === 'takeaway')
        .reduce((s, o) => s + o.totalCents, 0),
      delivery: validOrders
        .filter((o) => o.orderType === 'delivery')
        .reduce((s, o) => s + o.totalCents, 0),
    };

    const dishVolume = new Map<string, { name: string; qty: number; revenueCents: number }>();
    for (const o of validOrders) {
      for (const line of o.items) {
        const cur = dishVolume.get(line.menuItemId) ?? {
          name: line.name,
          qty: 0,
          revenueCents: 0,
        };
        cur.qty += line.quantity;
        cur.revenueCents += line.lineTotalCents;
        dishVolume.set(line.menuItemId, cur);
      }
    }

    const topDishes = Array.from(dishVolume.values())
      .sort((a, b) => b.revenueCents - a.revenueCents)
      .slice(0, 6);

    const lowStockCount = inventory.filter(
      (i) => i.currentStock <= i.reorderPoint,
    ).length;
    const occupiedTablesCount = tables.filter((t) => t.status === 'occupied').length;

    return {
      orderCount: validOrders.length,
      grossRevenueCents,
      netCollectedCents,
      totalExpensesCents,
      estimatedCogsCents,
      netOperatingCents,
      avgTicketCents,
      byChannel,
      topDishes,
      lowStockCount,
      occupiedTablesCount,
    };
  }, [allOrders, payments, expenses, inventory, tables, menuItems]);

  const handleExportSalesCsv = async () => {
    try {
      const csv = await exportSanitizedCsv({
        filename: 'atelier_sales_report',
        headers: [
          'Order Number',
          'Channel',
          'Order Type',
          'Customer',
          'Status',
          'Payment Status',
          'Subtotal',
          'Discount',
          'Tax',
          'Total',
        ],
        rows: allOrders.map((o) => [
          o.orderNumber,
          o.channel,
          o.orderType,
          o.customerName,
          o.status,
          o.paymentStatus,
          (o.subtotalCents / 100).toFixed(2),
          (o.discountCents / 100).toFixed(2),
          (o.taxCents / 100).toFixed(2),
          (o.totalCents / 100).toFixed(2),
        ]),
      });

      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'atelier_sales_report.csv');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      pushToast('Report exported', 'Sales CSV downloaded.', 'success');
    } catch (err) {
      pushToast(
        'Export failed',
        err instanceof Error ? err.message : 'Unable to export CSV',
        'error',
      );
    }
  };

  const maxChannelRevenue = Math.max(
    1,
    metrics.byChannel.dine_in,
    metrics.byChannel.takeaway,
    metrics.byChannel.delivery,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-stone-950 font-sans">
            Operational &amp; Financial Overview
          </h2>
          <p className="text-xs text-stone-500">
            Live metrics aggregated from Firestore orders, payments, inventory, and expense ledgers.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleExportSalesCsv()}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-stone-800 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export Sales CSV</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-stone-200 rounded-xl p-5">
          <p className="text-xs text-stone-500">Gross Sales</p>
          <p className="font-mono text-2xl font-semibold text-stone-950 tabular-nums mt-1">
            {formatMoney(metrics.grossRevenueCents, settings.currencyCode)}
          </p>
          <p className="text-xs text-stone-500 mt-1 tabular-nums">
            {metrics.orderCount} active/completed orders
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-5">
          <p className="text-xs text-stone-500">Net Operating Profit</p>
          <p
            className={`font-mono text-2xl font-semibold tabular-nums mt-1 ${
              metrics.netOperatingCents >= 0 ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {formatMoney(metrics.netOperatingCents, settings.currencyCode)}
          </p>
          <p className="text-xs text-stone-500 mt-1 tabular-nums">
            COGS {formatMoney(metrics.estimatedCogsCents, settings.currencyCode)} · Exp{' '}
            {formatMoney(metrics.totalExpensesCents, settings.currencyCode)}
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-5">
          <p className="text-xs text-stone-500">Average Check Size</p>
          <p className="font-mono text-2xl font-semibold text-stone-950 tabular-nums mt-1">
            {formatMoney(metrics.avgTicketCents, settings.currencyCode)}
          </p>
          <p className="text-xs text-stone-500 mt-1 tabular-nums">
            Net collected {formatMoney(metrics.netCollectedCents, settings.currencyCode)}
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-5">
          <p className="text-xs text-stone-500">Floor &amp; Stock Alerts</p>
          <p className="font-mono text-2xl font-semibold text-stone-950 tabular-nums mt-1">
            {metrics.lowStockCount} Low SKUs
          </p>
          <p className="text-xs text-stone-500 mt-1 tabular-nums">
            {metrics.occupiedTablesCount} / {tables.length} tables occupied
          </p>
        </div>
      </div>

      {/* Revenue by Fulfillment & Top Performing Plates */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white border border-stone-200 rounded-xl p-6 space-y-5">
          <h3 className="text-sm font-semibold text-stone-900 font-sans">
            Revenue by Service Channel
          </h3>
          <div className="space-y-4">
            {(
              [
                { label: 'Dine-In Service', value: metrics.byChannel.dine_in },
                { label: 'Local Delivery', value: metrics.byChannel.delivery },
                { label: 'Takeaway Counter', value: metrics.byChannel.takeaway },
              ] as const
            ).map((row) => {
              const pct = Math.round((row.value / maxChannelRevenue) * 100);
              return (
                <div key={row.label} className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-stone-700">{row.label}</span>
                    <span className="font-mono font-semibold text-stone-900 tabular-nums">
                      {formatMoney(row.value, settings.currencyCode)}
                    </span>
                  </div>
                  <div className="h-2.5 bg-stone-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#155E42] rounded-full transition-all duration-300"
                      style={{ width: `${Math.max(pct, row.value > 0 ? 4 : 0)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white border border-stone-200 rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-semibold text-stone-900 font-sans">
            Top Performing Menu Plates
          </h3>
          {metrics.topDishes.length === 0 ? (
            <p className="text-xs text-stone-500 py-8 text-center">
              Place orders via POS or Online Storefront to populate dish performance rankings.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-stone-200 text-stone-500 text-left">
                    <th className="py-2 font-medium">Dish</th>
                    <th className="py-2 font-medium text-right">Units Sold</th>
                    <th className="py-2 font-medium text-right">Gross Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {metrics.topDishes.map((d) => (
                    <tr key={d.name} className="hover:bg-stone-50/60">
                      <td className="py-2.5 font-medium text-stone-900">{d.name}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-stone-700">
                        {d.qty}
                      </td>
                      <td className="py-2.5 text-right font-mono font-semibold tabular-nums text-stone-900">
                        {formatMoney(d.revenueCents, settings.currencyCode)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
