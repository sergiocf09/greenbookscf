import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fmtMoney } from '@/lib/formatMoney';
import { parseLocalDate } from '@/lib/dateUtils';
import { format } from 'date-fns';
import { trs } from '@/i18n/tr';
import type { HistoricalBalanceDiscrepancy } from '@/lib/historicalBalanceDiscrepancies';

const money = (amount: number) => `${amount < 0 ? '−' : amount > 0 ? '+' : ''}$${fmtMoney(Math.abs(amount))}`;

export function HistoricalDiscrepancies({ rows }: { rows: HistoricalBalanceDiscrepancy[] }) {
  const [open, setOpen] = useState(false);
  if (!rows.length) return null;
  const total = rows.reduce((sum, row) => sum + row.difference, 0);
  return (
    <section className="border-t border-border pt-3 space-y-2">
      <Button variant="ghost" onClick={() => setOpen(value => !value)} aria-expanded={open}
        className="w-full h-auto px-0 py-1 justify-between gap-2 whitespace-normal text-left">
        <span className="min-w-0">{trs('Diferencias del registro')}</span>
        <span className="flex items-center gap-2 shrink-0 tabular-nums">
          {money(total)}{open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </span>
      </Button>
      {open && <>
        <p className="text-xs text-muted-foreground">{trs('El saldo guardado no coincide con las apuestas detalladas de estas rondas. La diferencia está incluida en el total, pero no se atribuye a una apuesta sin identificar su origen.')}</p>
        <div className="max-h-64 overflow-y-auto divide-y divide-border">
          {rows.map(row => <div key={`${row.roundId}:${row.rivalId}`} className="py-3 space-y-1">
            <p className="text-sm font-semibold break-words">{row.rivalName}</p>
            <p className="text-xs text-muted-foreground break-words">{format(parseLocalDate(row.date), 'dd/MM/yyyy')} · {row.courseName}</p>
            {[
              ['Saldo guardado', row.recordedAmount],
              ['Apuestas detalladas', row.detailedAmount],
              ['Diferencia', row.difference],
            ].map(([label, value]) => <div key={label} className="flex justify-between gap-2 text-xs">
              <span className="text-muted-foreground">{trs(String(label))}</span>
              <span className="tabular-nums shrink-0">{money(Number(value))}</span>
            </div>)}
          </div>)}
        </div>
      </>}
    </section>
  );
}