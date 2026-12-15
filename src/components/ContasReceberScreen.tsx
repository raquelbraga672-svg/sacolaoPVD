/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CompletedSale, Customer, Recebimento } from '../types';

type MetodoRecebimento = Recebimento['method'];

interface ReceiveInput {
  customerId: string;
  customerName: string;
  amount: number;
  method: MetodoRecebimento;
  note: string;
}

interface ContasReceberScreenProps {
  sales: CompletedSale[];
  customers: Customer[];
  recebimentos: Recebimento[];
  rulesProblem: boolean;
  onReceive: (input: ReceiveInput) => Promise<boolean>;
  onDeleteRecebimento: (id: string) => Promise<void>;
  onToast: (message: string, type?: 'success' | 'info') => void;
}

const METODOS: { id: MetodoRecebimento; label: string; key: string }[] = [
  { id: 'dinheiro', label: 'Dinheiro', key: 'F1' },
  { id: 'pix', label: 'Pix', key: 'F2' },
  { id: 'debito', label: 'Débito', key: 'F3' },
  { id: 'credito', label: 'Crédito', key: 'F4' }
];

const METODO_LABEL: Record<MetodoRecebimento, string> = {
  dinheiro: 'Dinheiro',
  pix: 'Pix',
  debito: 'Débito',
  credito: 'Crédito'
};

const brl = (n: number) =>
  (Number(n) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

const dayOf = (timestamp: string) => (timestamp || '').split(' ')[0];

interface SaleStatus {
  sale: CompletedSale;
  remaining: number;
}

interface DebtorRow {
  customerId: string;
  name: string;
  phone: string;
  debt: number;
  paid: number;
  balance: number;
  lastPurchase: string;
  sales: SaleStatus[];
  payments: Recebimento[];
}

export default function ContasReceberScreen({
  sales,
  customers,
  recebimentos,
  rulesProblem,
  onReceive,
  onDeleteRecebimento,
  onToast
}: ContasReceberScreenProps) {
  const [query, setQuery] = useState('');
  const [showPaid, setShowPaid] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [receiveFor, setReceiveFor] = useState<string | null>(null);
  const [detailsFor, setDetailsFor] = useState<string | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);

  // ---- contas: vendas em "conta a receber" menos o que já foi pago, por cliente
  const rows: DebtorRow[] = useMemo(() => {
    const byCustomer = new Map<string, CompletedSale[]>();
    sales.forEach((s) => {
      if (s.paymentMethod === 'conta_receber' && s.customerId) {
        const list = byCustomer.get(s.customerId) || [];
        list.push(s);
        byCustomer.set(s.customerId, list);
      }
    });

    const result: DebtorRow[] = [];
    byCustomer.forEach((customerSales, customerId) => {
      const customer = customers.find((c) => c.id === customerId);
      const payments = recebimentos.filter((r) => r.customerId === customerId);
      const paid = round2(payments.reduce((sum, p) => sum + p.amount, 0));
      const debt = round2(customerSales.reduce((sum, s) => sum + s.total, 0));

      // O que foi pago abate das compras mais antigas primeiro
      const ordered = [...customerSales].sort((a, b) => {
        const ka = (a as unknown as { createdAtIso?: string }).createdAtIso || a.date || '';
        const kb = (b as unknown as { createdAtIso?: string }).createdAtIso || b.date || '';
        return ka.localeCompare(kb);
      });
      let credit = paid;
      const statuses: SaleStatus[] = ordered.map((sale) => {
        const used = Math.min(credit, sale.total);
        credit = round2(credit - used);
        return { sale, remaining: round2(sale.total - used) };
      });

      const last = ordered[ordered.length - 1];
      result.push({
        customerId,
        name: customer?.name || last?.customerName || 'Cliente',
        phone: customer?.phone || '',
        debt,
        paid,
        balance: round2(debt - paid),
        lastPurchase: last ? dayOf(last.timestamp) : '',
        sales: statuses.reverse(),
        payments
      });
    });

    return result.sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name, 'pt-BR'));
  }, [sales, customers, recebimentos]);

  const visibleRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (!showPaid && r.balance <= 0.004) return false;
      if (!q) return true;
      return r.name.toLowerCase().includes(q) || r.phone.replace(/\D/g, '').includes(q.replace(/\D/g, '') || '§');
    });
  }, [rows, query, showPaid]);

  const totalToReceive = round2(rows.reduce((sum, r) => sum + Math.max(0, r.balance), 0));
  const debtorsCount = rows.filter((r) => r.balance > 0.004).length;
  const todayStr = new Date().toLocaleDateString('pt-BR');
  const receivedToday = round2(
    recebimentos.filter((r) => dayOf(r.timestamp) === todayStr).reduce((sum, r) => sum + r.amount, 0)
  );

  useEffect(() => {
    if (selectedIdx > visibleRows.length - 1) setSelectedIdx(Math.max(0, visibleRows.length - 1));
  }, [visibleRows.length, selectedIdx]);

  const receiveRow = rows.find((r) => r.customerId === receiveFor) || null;
  const detailsRow = rows.find((r) => r.customerId === detailsFor) || null;

  // ---- atalhos da tela (só quando nenhuma janela está aberta)
  useEffect(() => {
    if (receiveFor || detailsFor) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIdx((i) => Math.min(visibleRows.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter') {
        const row = visibleRows[selectedIdx];
        if (row && row.balance > 0.004) {
          e.preventDefault();
          setReceiveFor(row.customerId);
        }
      } else if ((e.key === 'F3' || e.key === 'd' || e.key === 'D') && !(e.target instanceof HTMLInputElement)) {
        const row = visibleRows[selectedIdx];
        if (row) {
          e.preventDefault();
          setDetailsFor(row.customerId);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [receiveFor, detailsFor, visibleRows, selectedIdx]);

  return (
    <div className="max-w-5xl mx-auto w-full p-4 md:p-6 space-y-5 pb-28 md:pb-8">
      <div>
        <h1 className="text-2xl md:text-3xl font-black text-slate-900">Contas a receber</h1>
        <p className="text-sm text-slate-500">
          Vendas marcadas como "Conta a receber" no pagamento. Registre aqui o que cada cliente pagar.
        </p>
      </div>

      {rulesProblem && (
        <div className="bg-amber-50 border border-amber-300 text-amber-900 rounded-xl p-4 text-sm">
          Não consegui ler os recebimentos. Atualize as regras do Firebase com o texto novo (que inclui "recebimentos") e
          recarregue o sistema com Ctrl+F5. Enquanto isso, os saldos abaixo não descontam pagamentos.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500">Total a receber</div>
          <div className="text-2xl font-black text-rose-700 tabular-nums mt-1">{brl(totalToReceive)}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500">Clientes com saldo</div>
          <div className="text-2xl font-black text-slate-900 tabular-nums mt-1">{debtorsCount}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500">Recebido hoje</div>
          <div className="text-2xl font-black text-emerald-700 tabular-nums mt-1">{brl(receivedToday)}</div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        <input
          ref={searchRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelectedIdx(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              e.stopPropagation();
              setSelectedIdx((i) => Math.min(visibleRows.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              e.stopPropagation();
              setSelectedIdx((i) => Math.max(0, i - 1));
            }
          }}
          placeholder="Buscar cliente por nome ou telefone (F2)"
          className="flex-1 bg-white border border-slate-300 rounded-xl px-4 py-3 text-base outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
        />
        <label className="flex items-center gap-2 text-sm font-bold text-slate-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showPaid}
            onChange={(e) => setShowPaid(e.target.checked)}
            className="w-4 h-4"
          />
          Mostrar quem já pagou tudo
        </label>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {visibleRows.length === 0 ? (
          <div className="p-8 text-center text-slate-500 text-sm">
            {rows.length === 0
              ? 'Nenhuma venda em conta a receber ainda. Na hora de pagar, escolha "Conta a receber" (F6) e o cliente.'
              : 'Nenhum cliente encontrado com saldo em aberto.'}
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {visibleRows.map((row, i) => {
              const quitado = row.balance <= 0.004;
              const ativo = i === selectedIdx;
              return (
                <li
                  key={row.customerId}
                  onClick={() => setSelectedIdx(i)}
                  className={`flex flex-col sm:flex-row sm:items-center gap-3 p-4 cursor-pointer ${
                    ativo ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex-1 min-w-0">
                    <div className="font-black text-slate-900 truncate">{row.name}</div>
                    <div className="text-xs text-slate-500">
                      {row.phone ? `${row.phone} · ` : ''}
                      {row.lastPurchase ? `última compra em ${row.lastPurchase}` : ''}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className={`text-xl font-black tabular-nums ${quitado ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {quitado ? 'Pago' : brl(row.balance)}
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      comprou {brl(row.debt)} · pagou {brl(row.paid)}
                    </div>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDetailsFor(row.customerId);
                      }}
                      className="px-3 py-2 rounded-xl border border-slate-300 text-slate-700 text-sm font-bold hover:bg-slate-100 cursor-pointer"
                    >
                      Detalhes (D)
                    </button>
                    {!quitado && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setReceiveFor(row.customerId);
                        }}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black cursor-pointer"
                      >
                        Receber (Enter)
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <p className="text-xs text-slate-500">
        Atalhos: F2 busca, setas escolhem o cliente, Enter recebe, D mostra os detalhes.
      </p>

      {receiveRow && (
        <ReceiveModal
          row={receiveRow}
          onClose={() => setReceiveFor(null)}
          onConfirm={async (input) => {
            const ok = await onReceive(input);
            if (ok) setReceiveFor(null);
          }}
          onToast={onToast}
        />
      )}

      {detailsRow && (
        <DetailsModal
          row={detailsRow}
          onClose={() => setDetailsFor(null)}
          onReceive={() => {
            setDetailsFor(null);
            setReceiveFor(detailsRow.customerId);
          }}
          onDeleteRecebimento={onDeleteRecebimento}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Janela: receber pagamento
// ---------------------------------------------------------------------------
function ReceiveModal({
  row,
  onClose,
  onConfirm,
  onToast
}: {
  row: DebtorRow;
  onClose: () => void;
  onConfirm: (input: ReceiveInput) => Promise<void>;
  onToast: (message: string, type?: 'success' | 'info') => void;
}) {
  const [amountText, setAmountText] = useState(row.balance.toFixed(2).replace('.', ','));
  const [method, setMethod] = useState<MetodoRecebimento>('dinheiro');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);

  const amount = round2(parseFloat(amountText.replace(/\./g, '').replace(',', '.')) || 0);
  const afterBalance = round2(row.balance - amount);

  const confirmar = async () => {
    if (saving) return;
    if (amount <= 0) {
      onToast('Digite o valor recebido.', 'info');
      return;
    }
    if (amount > row.balance + 0.004) {
      onToast(`O valor é maior que o saldo (${brl(row.balance)}).`, 'info');
      return;
    }
    setSaving(true);
    try {
      await onConfirm({
        customerId: row.customerId,
        customerName: row.name,
        amount,
        method,
        note
      });
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    amountRef.current?.focus();
    amountRef.current?.select();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const atalho = METODOS.find((m) => m.key === e.key);
      if (atalho) {
        e.preventDefault();
        e.stopPropagation();
        setMethod(atalho.id);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        void confirmar();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  return (
    <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
        <div className="p-5 bg-emerald-700 text-white">
          <div className="text-xs font-bold uppercase tracking-wider opacity-80">Receber pagamento</div>
          <div className="text-2xl font-black truncate">{row.name}</div>
          <div className="text-sm opacity-90">Saldo em aberto: {brl(row.balance)}</div>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label className="text-sm font-bold text-slate-700 uppercase tracking-wide block mb-1">
              Valor recebido (R$)
            </label>
            <div className="flex gap-2">
              <input
                ref={amountRef}
                type="text"
                inputMode="decimal"
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
                className="flex-1 text-3xl font-black tabular-nums border border-slate-300 rounded-xl px-4 py-2 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15"
              />
              <button
                type="button"
                onClick={() => setAmountText(row.balance.toFixed(2).replace('.', ','))}
                className="px-3 rounded-xl border border-slate-300 text-sm font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Pagar tudo
              </button>
            </div>
            <div className="text-xs text-slate-500 mt-1">
              {amount > 0 && afterBalance > 0.004 && `Depois deste pagamento, ainda fica devendo ${brl(afterBalance)}.`}
              {amount > 0 && afterBalance <= 0.004 && afterBalance >= -0.004 && 'Esse pagamento quita a conta.'}
            </div>
          </div>

          <div>
            <div className="text-sm font-bold text-slate-700 uppercase tracking-wide mb-2">Forma de pagamento</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {METODOS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMethod(m.id)}
                  className={`py-2.5 rounded-xl border-2 text-sm cursor-pointer ${
                    method === m.id
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800 font-black'
                      : 'border-slate-200 text-slate-700 font-bold hover:border-slate-300'
                  }`}
                >
                  {m.label} ({m.key})
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-sm font-bold text-slate-700 uppercase tracking-wide block mb-1">
              Observação (opcional)
            </label>
            <input
              type="text"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ex: pagou parte da compra de sábado"
              className="w-full border border-slate-300 rounded-xl px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </div>
        </div>

        <div className="p-4 bg-slate-50 border-t border-slate-200 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onClose}
            className="py-3 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-200 cursor-pointer"
          >
            Voltar (Esc)
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void confirmar()}
            className="py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black cursor-pointer disabled:opacity-60"
          >
            {saving ? 'Salvando...' : 'Confirmar recebimento (Enter)'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Janela: detalhes da cliente (compras e pagamentos)
// ---------------------------------------------------------------------------
function DetailsModal({
  row,
  onClose,
  onReceive,
  onDeleteRecebimento
}: {
  row: DebtorRow;
  onClose: () => void;
  onReceive: () => void;
  onDeleteRecebimento: (id: string) => Promise<void>;
}) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (confirmDeleteId) setConfirmDeleteId(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  return (
    <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
        <div className="p-5 bg-slate-800 text-white flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-bold uppercase tracking-wider opacity-70">Detalhes da conta</div>
            <div className="text-2xl font-black truncate">{row.name}</div>
            <div className="text-sm opacity-90 tabular-nums">
              Comprou {brl(row.debt)} · Pagou {brl(row.paid)} ·{' '}
              <strong>{row.balance > 0.004 ? `Deve ${brl(row.balance)}` : 'Conta quitada'}</strong>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-white/80 hover:text-white cursor-pointer" aria-label="Fechar">
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          <section>
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-700 mb-2">Compras</h3>
            <ul className="space-y-2">
              {row.sales.map(({ sale, remaining }) => {
                const status = remaining <= 0.004 ? 'Paga' : remaining < sale.total - 0.004 ? 'Parcial' : 'Em aberto';
                const cor =
                  status === 'Paga'
                    ? 'bg-emerald-100 text-emerald-800'
                    : status === 'Parcial'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-rose-100 text-rose-800';
                return (
                  <li key={sale.id} className="border border-slate-200 rounded-xl p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-800">{dayOf(sale.timestamp)}</span>
                      <span className={`text-xs font-black px-2 py-0.5 rounded-full ${cor}`}>{status}</span>
                      <span className="font-black tabular-nums">{brl(sale.total)}</span>
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      {sale.items
                        .slice(0, 6)
                        .map((it) => it.productName)
                        .join(', ')}
                      {sale.items.length > 6 ? ` e mais ${sale.items.length - 6}` : ''}
                    </div>
                    {status !== 'Paga' && (
                      <div className="text-xs font-bold text-rose-700 mt-1 tabular-nums">Falta {brl(remaining)}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          <section>
            <h3 className="text-sm font-black uppercase tracking-wider text-slate-700 mb-2">Pagamentos recebidos</h3>
            {row.payments.length === 0 ? (
              <p className="text-sm text-slate-500">Nenhum pagamento registrado ainda.</p>
            ) : (
              <ul className="space-y-2">
                {row.payments.map((p) => (
                  <li key={p.id} className="border border-slate-200 rounded-xl p-3 flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-bold text-slate-800">
                        {dayOf(p.timestamp)} · {METODO_LABEL[p.method]}
                      </div>
                      {p.note && <div className="text-xs text-slate-500 truncate">{p.note}</div>}
                    </div>
                    <div className="font-black tabular-nums text-emerald-700">{brl(p.amount)}</div>
                    {confirmDeleteId === p.id ? (
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteRecebimento(p.id);
                          setConfirmDeleteId(null);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-black cursor-pointer"
                      >
                        Confirmar exclusão
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(p.id)}
                        className="px-2 py-1.5 rounded-lg border border-slate-300 text-slate-500 hover:text-rose-700 text-xs font-bold cursor-pointer"
                        title="Apagar este pagamento (se foi lançado por engano)"
                      >
                        Apagar
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="p-4 bg-slate-50 border-t border-slate-200 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onClose}
            className="py-3 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-200 cursor-pointer"
          >
            Fechar (Esc)
          </button>
          {row.balance > 0.004 ? (
            <button
              type="button"
              onClick={onReceive}
              className="py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black cursor-pointer"
            >
              Receber pagamento
            </button>
          ) : (
            <span />
          )}
        </div>
      </div>
    </div>
  );
}
