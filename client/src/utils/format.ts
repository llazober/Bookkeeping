export function formatCurrency(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const num = typeof value === 'string' ? Number(value) : value;
  if (Number.isNaN(num)) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatMoneyOrZero(value: string | number | null | undefined): string {
  const num = Number(value || 0);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function statusBadgeClass(status: string): string {
  switch (status) {
    case 'Posted':
      return 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20';
    case 'Approved':
      return 'bg-blue-50 text-blue-700 ring-1 ring-blue-600/20';
    case 'Void':
      return 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/20 line-through';
    default:
      return 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/20';
  }
}

export function accountTypeBadgeClass(type: string): string {
  switch (type) {
    case 'Current Asset':
    case 'Fixed Asset':
    case 'Other Asset':
      return 'bg-sky-50 text-sky-700 ring-1 ring-sky-600/15';
    case 'Current Liability':
    case 'Long Term Liability':
      return 'bg-purple-50 text-purple-700 ring-1 ring-purple-600/15';
    case 'Capital':
      return 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-600/15';
    case 'Income':
      return 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15';
    case 'Cost of Goods':
      return 'bg-orange-50 text-orange-700 ring-1 ring-orange-600/15';
    case 'Expense':
      return 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/15';
    default:
      return 'bg-slate-100 text-slate-700 ring-1 ring-slate-500/15';
  }
}

