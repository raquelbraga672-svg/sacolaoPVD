/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { CompletedSale, PaymentMethodType } from '../types';
import ReceiptPrintModal from './ReceiptPrintModal';

interface FinanceiroScreenProps {
  sales: CompletedSale[];
  currentCartCount: number;
  onDuplicateSale: (sale: CompletedSale, mode: 'replace' | 'append') => void;
  onNavigate: (tab: string) => void;
}

const PAYMENT_SHORT_LABELS: Record<PaymentMethodType, string> = {
  dinheiro: 'Dinheiro',
  pix: 'Pix',
  debito: 'Débito',
  credito: 'Crédito',
  conta_receber: 'Conta a receber'
};

const PAYMENT_BADGE_CLASSES: Record<PaymentMethodType, string> = {
  dinheiro: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  pix: 'bg-teal-50 text-teal-800 border-teal-200',
  debito: 'bg-sky-50 text-sky-800 border-sky-200',
  credito: 'bg-amber-50 text-amber-800 border-amber-200',
  conta_receber: 'bg-rose-50 text-rose-800 border-rose-200'
};

export default function FinanceiroScreen({
  sales,
  currentCartCount,
  onDuplicateSale,
  onNavigate
}: FinanceiroScreenProps) {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [paymentFilter, setPaymentFilter] = useState<'todas' | PaymentMethodType>('todas');
  const [periodFilter, setPeriodFilter] = useState<'todas' | 'hoje' | '7dias'>('todas');
  const [expandedSaleId, setExpandedSaleId] = useState<string | null>(null);
  const [reprintSale, setReprintSale] = useState<CompletedSale | null>(null);
  const [duplicateConfirmSale, setDuplicateConfirmSale] = useState<CompletedSale | null>(null);

  const formatBRL = (val: number) =>
    `R$ ${val.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const todayIso = new Date().toISOString().split('T')[0];

  const filteredSales = useMemo(() => {
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const sevenDaysIso = sevenDaysAgo.toISOString().split('T')[0];

    return sales.filter((sale) => {
      if (paymentFilter !== 'todas' && sale.paymentMethod !== paymentFilter) {
        return false;
      }
      if (periodFilter === 'hoje' && sale.date !== todayIso) {
        return false;
      }
      if (periodFilter === '7dias' && sale.date < sevenDaysIso) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesId = sale.saleId.toLowerCase().includes(q);
        const matchesCustomer = (sale.customerName || 'consumidor final').toLowerCase().includes(q);
        const matchesItems = sale.items.some((i) => i.productName.toLowerCase().includes(q));
        if (!matchesId && !matchesCustomer && !matchesItems) {
          return false;
        }
      }
      return true;
    });
  }, [sales, paymentFilter, periodFilter, searchQuery, todayIso]);

  const salesMetrics = useMemo(() => {
    const totalRevenue = filteredSales.reduce((sum, s) => sum + s.total, 0);
    const count = filteredSales.length;
    const averageTicket = count > 0 ? totalRevenue / count : 0;
    const byMethod: Record<PaymentMethodType, number> = {
      dinheiro: 0,
      pix: 0,
      debito: 0,
      credito: 0,
      conta_receber: 0
    };
    filteredSales.forEach((s) => {
      byMethod[s.paymentMethod] += s.total;
    });
    return { totalRevenue, count, averageTicket, byMethod };
  }, [filteredSales]);

  const handleTriggerDuplicate = (sale: CompletedSale) => {
    if (currentCartCount > 0) {
      setDuplicateConfirmSale(sale);
    } else {
      onDuplicateSale(sale, 'replace');
    }
  };

  return (
    <div className="space-y-6 p-4 md:p-6 animate-fade-in">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-xl border border-outline-variant/25 shadow-sm">
        <div>
          <h2 className="text-xl font-black text-slate-900">Vendas Feitas e Concluídas</h2>
          <p className="text-xs md:text-sm text-slate-500">
            Consulte comprovantes emitidos, duplique vendas para o PDV ou reimprima a 2ª via.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('pdv')}
          className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs md:text-sm flex items-center justify-center gap-2 cursor-pointer shadow-sm transition-colors whitespace-nowrap shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]">point_of_sale</span>
          <span>Nova Venda no PDV</span>
        </button>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-outline-variant/25 p-5 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Faturamento Concluído
          </p>
          <p className="text-2xl font-black font-mono tabular-nums text-emerald-800">
            {formatBRL(salesMetrics.totalRevenue)}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {periodFilter === 'hoje'
              ? 'Somente vendas de hoje'
              : periodFilter === '7dias'
              ? 'Últimos 7 dias'
              : 'Histórico completo'}
          </p>
        </div>

        <div className="bg-white rounded-xl border border-outline-variant/25 p-5 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Vendas Concluídas
          </p>
          <p className="text-2xl font-black font-mono tabular-nums text-slate-900">
            {salesMetrics.count}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {sales.length} vendas registradas no total
          </p>
        </div>

        <div className="bg-white rounded-xl border border-outline-variant/25 p-5 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
            Ticket Médio
          </p>
          <p className="text-2xl font-black font-mono tabular-nums text-slate-900">
            {formatBRL(salesMetrics.averageTicket)}
          </p>
          <p className="text-xs text-slate-500 mt-1">Média por comprovante emitido</p>
        </div>

        <div className="bg-white rounded-xl border border-outline-variant/25 p-5 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
            Por Forma de Pagamento
          </p>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-600">Dinheiro</span>
              <span className="font-mono font-bold tabular-nums text-slate-900">
                {formatBRL(salesMetrics.byMethod.dinheiro)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Pix</span>
              <span className="font-mono font-bold tabular-nums text-slate-900">
                {formatBRL(salesMetrics.byMethod.pix)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Débito</span>
              <span className="font-mono font-bold tabular-nums text-slate-900">
                {formatBRL(salesMetrics.byMethod.debito)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Crédito</span>
              <span className="font-mono font-bold tabular-nums text-slate-900">
                {formatBRL(salesMetrics.byMethod.credito)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Search & Filters Bar */}
      <div className="bg-white rounded-xl border border-outline-variant/25 p-4 shadow-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1">
            <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-[20px]">
              search
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar por código (ex: PIMP-849201), cliente ou produto..."
              className="w-full pl-10 pr-9 py-2.5 bg-slate-50 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-600 focus:bg-white transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer p-1"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl shrink-0">
            {[
              { id: 'todas', label: 'Todas' },
              { id: 'hoje', label: 'Hoje' },
              { id: '7dias', label: '7 dias' }
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriodFilter(opt.id as 'todas' | 'hoje' | '7dias')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  periodFilter === opt.id
                    ? 'bg-white text-emerald-800 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto shrink-0">
            {[
              { id: 'todas', label: 'Todos Pgto' },
              { id: 'dinheiro', label: 'Dinheiro' },
              { id: 'pix', label: 'Pix' },
              { id: 'debito', label: 'Débito' },
              { id: 'credito', label: 'Crédito' },
              { id: 'conta_receber', label: 'Conta a receber' }
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPaymentFilter(opt.id as 'todas' | PaymentMethodType)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  paymentFilter === opt.id
                    ? 'bg-white text-emerald-800 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Completed Sales Table */}
      <div className="bg-white rounded-xl border border-outline-variant/25 shadow-sm overflow-hidden">
        {filteredSales.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-16 h-16 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
              <span className="material-symbols-outlined text-[34px]">receipt_long</span>
            </div>
            <h3 className="text-lg font-bold text-slate-800">
              {sales.length === 0
                ? 'Nenhuma venda concluída registrada ainda'
                : 'Nenhuma venda encontrada com os filtros atuais'}
            </h3>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              {sales.length === 0
                ? 'Finalize uma venda no Ponto de Venda (PDV) para acompanhá-la, duplicá-la ou reimprimir o comprovante por aqui.'
                : 'Tente limpar a busca ou selecionar outro período ou forma de pagamento.'}
            </p>
            <div className="pt-2 flex items-center justify-center gap-3">
              {sales.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setPaymentFilter('todas');
                    setPeriodFilter('todas');
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  Limpar Filtros
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('pdv')}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer"
              >
                Nova Venda no PDV
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3.5 px-4">Venda / Data</th>
                  <th className="py-3.5 px-4">Cliente</th>
                  <th className="py-3.5 px-4">Itens</th>
                  <th className="py-3.5 px-4">Pagamento</th>
                  <th className="py-3.5 px-4 text-right">Total</th>
                  <th className="py-3.5 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredSales.map((sale) => {
                  const isExpanded = expandedSaleId === sale.id;
                  const itemsSummary = sale.items
                    .slice(0, 2)
                    .map((i) => i.productName)
                    .join(', ');
                  const remainingItems = sale.items.length - 2;

                  return (
                    <React.Fragment key={sale.id}>
                      <tr className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 px-4 align-middle">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-xs text-slate-900 tabular-nums">
                              {sale.saleId}
                            </span>
                            <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                              Concluída
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                            {sale.timestamp}
                          </p>
                        </td>

                        <td className="py-3.5 px-4 align-middle">
                          <span className="font-semibold text-slate-800 block">
                            {sale.customerName || 'Consumidor Final'}
                          </span>
                          <span className="text-xs text-slate-500">Op: {sale.operatorName}</span>
                        </td>

                        <td className="py-3.5 px-4 align-middle max-w-xs">
                          <button
                            type="button"
                            onClick={() => setExpandedSaleId(isExpanded ? null : sale.id)}
                            className="text-left group cursor-pointer"
                          >
                            <span className="font-semibold text-slate-800 group-hover:text-emerald-700 block truncate">
                              {itemsSummary}
                              {remainingItems > 0 ? ` +${remainingItems}` : ''}
                            </span>
                            <span className="text-xs text-emerald-700 font-semibold inline-flex items-center gap-0.5">
                              <span>
                                {sale.items.length} {sale.items.length === 1 ? 'item' : 'itens'} ·{' '}
                                {isExpanded ? 'Ocultar detalhes' : 'Ver itens'}
                              </span>
                              <span className="material-symbols-outlined text-[15px]">
                                {isExpanded ? 'expand_less' : 'expand_more'}
                              </span>
                            </span>
                          </button>
                        </td>

                        <td className="py-3.5 px-4 align-middle">
                          <span
                            className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-xs font-bold whitespace-nowrap ${
                              PAYMENT_BADGE_CLASSES[sale.paymentMethod]
                            }`}
                          >
                            {PAYMENT_SHORT_LABELS[sale.paymentMethod]}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 align-middle text-right">
                          <span className="font-mono font-black text-base text-slate-900 tabular-nums whitespace-nowrap">
                            {formatBRL(sale.total)}
                          </span>
                          {sale.discount > 0 && (
                            <span className="block text-[11px] text-emerald-700 font-mono tabular-nums">
                              Desc: -{formatBRL(sale.discount)}
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 px-4 align-middle text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => handleTriggerDuplicate(sale)}
                              className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 border border-slate-200 hover:border-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                              title="Duplicar itens desta venda para o PDV"
                            >
                              <span className="material-symbols-outlined text-[16px]">
                                content_copy
                              </span>
                              <span>Duplicar</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setReprintSale(sale)}
                              className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors shadow-sm whitespace-nowrap shrink-0"
                              title="Reimprimir comprovante desta venda"
                            >
                              <span className="material-symbols-outlined text-[16px]">print</span>
                              <span>Reimprimir</span>
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-50/90">
                          <td colSpan={6} className="px-4 py-4">
                            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 text-xs text-slate-600">
                                <span>
                                  Itens da venda{' '}
                                  <strong className="font-mono text-slate-900">{sale.saleId}</strong>
                                </span>
                                <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                                  <span>Subtotal: {formatBRL(sale.subtotal)}</span>
                                  {sale.discount > 0 && (
                                    <span className="text-emerald-700">
                                      Desconto: -{formatBRL(sale.discount)}
                                    </span>
                                  )}
                                  {sale.cashReceived !== undefined && (
                                    <span>
                                      Recebido: {formatBRL(sale.cashReceived)} · Troco:{' '}
                                      {formatBRL(sale.change || 0)}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="divide-y divide-slate-100">
                                {sale.items.map((item, idx) => (
                                  <div
                                    key={`${sale.id}-det-${idx}`}
                                    className="py-2 flex items-center justify-between text-xs"
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span className="font-mono text-slate-400 w-5">{idx + 1}.</span>
                                      <span className="font-bold text-slate-800 truncate">
                                        {item.productName}
                                      </span>
                                      <span className="text-slate-500 font-mono tabular-nums">
                                        {item.quantity} {item.unitType} × {formatBRL(item.unitPrice)}
                                      </span>
                                    </div>
                                    <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                                      {formatBRL(item.total)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL: REIMPRIMIR COMPROVANTE */}
      {reprintSale && (
        <ReceiptPrintModal
          sale={reprintSale}
          title="Reimpressão de Comprovante"
          closeLabel="Fechar"
          closeIcon="close"
          isReprint={true}
          onClose={() => setReprintSale(null)}
        />
      )}

      {/* MODAL: CONFIRMAR MODO DE DUPLICAÇÃO */}
      {duplicateConfirmSale && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[24px]">content_copy</span>
              </div>
              <div>
                <h3 className="text-lg font-black text-slate-900">
                  Duplicar Venda {duplicateConfirmSale.saleId}
                </h3>
                <p className="text-xs text-slate-500">
                  Já existem {currentCartCount} {currentCartCount === 1 ? 'item' : 'itens'} no
                  carrinho do PDV.
                </p>
              </div>
            </div>

            <p className="text-sm text-slate-600">
              Deseja substituir o carrinho atual pelos itens desta venda ou adicioná-los aos itens
              que já estão no PDV?
            </p>

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  const target = duplicateConfirmSale;
                  setDuplicateConfirmSale(null);
                  onDuplicateSale(target, 'replace');
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm cursor-pointer"
              >
                Substituir Carrinho Atual e Ir ao PDV
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = duplicateConfirmSale;
                  setDuplicateConfirmSale(null);
                  onDuplicateSale(target, 'append');
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold text-sm cursor-pointer"
              >
                Somar aos Itens Atuais e Ir ao PDV
              </button>

              <button
                type="button"
                onClick={() => setDuplicateConfirmSale(null)}
                className="w-full py-2 px-4 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold text-sm cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
