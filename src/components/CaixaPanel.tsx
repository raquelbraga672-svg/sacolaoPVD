/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import {
  CompletedSale,
  CashRegisterSession,
  PaymentMethodType
} from '../types';
import ReceiptPrintModal from './ReceiptPrintModal';

interface CaixaPanelProps {
  sales: CompletedSale[];
  activeCashSession: CashRegisterSession | null;
  closedCashSessions: CashRegisterSession[];
  onOpenCashRegister: (operatorName: string, openingBalance: number) => void;
  deviceRegister?: string;
  onChangeDeviceRegister?: (name: string) => void;
  openRegisterNames?: string[];
  onRegisterCashMovement: (type: 'suprimento' | 'sangria', amount: number, description: string) => void;
  onCloseCashRegister: (countedCash: number) => void;
  onToast: (msg: string, type: 'success' | 'info') => void;
}

const PAYMENT_LABELS: Record<PaymentMethodType, string> = {
  dinheiro: 'Dinheiro',
  pix: 'Pix',
  debito: 'Cartão Débito',
  credito: 'Cartão Crédito',
  conta_receber: 'Conta a receber'
};

const MOVEMENT_TYPE_CONFIG: Record<
  'abertura' | 'venda' | 'suprimento' | 'sangria' | 'fechamento',
  { label: string; badgeClass: string; sign: '+' | '-' | '' }
> = {
  abertura: {
    label: 'Abertura',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    sign: '+'
  },
  venda: {
    label: 'Venda',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    sign: '+'
  },
  suprimento: {
    label: 'Suprimento',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
    sign: '+'
  },
  sangria: {
    label: 'Sangria',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    sign: '-'
  },
  fechamento: {
    label: 'Fechamento',
    badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
    sign: ''
  }
};

export default function CaixaPanel({
  sales,
  activeCashSession,
  closedCashSessions,
  onOpenCashRegister,
  deviceRegister,
  onChangeDeviceRegister,
  openRegisterNames = [],
  onRegisterCashMovement,
  onCloseCashRegister,
  onToast
}: CaixaPanelProps) {
  const [isOpenRegisterModalOpen, setIsOpenRegisterModalOpen] = useState<boolean>(false);
  const [openOperatorName, setOpenOperatorName] = useState<string>(() => {
    try {
      return localStorage.getItem('sacolao_operador') || '';
    } catch {
      return '';
    }
  });
  const [openBalanceInput, setOpenBalanceInput] = useState<string>('200,00');

  const [movementModalType, setMovementModalType] = useState<'suprimento' | 'sangria' | null>(null);
  const [movementAmountInput, setMovementAmountInput] = useState<string>('');
  const [movementDescInput, setMovementDescInput] = useState<string>('');

  const [isCloseRegisterModalOpen, setIsCloseRegisterModalOpen] = useState<boolean>(false);
  const [countedCashInput, setCountedCashInput] = useState<string>('');
  const [expandedClosedSessionId, setExpandedClosedSessionId] = useState<string | null>(null);
  const [reprintSale, setReprintSale] = useState<CompletedSale | null>(null);

  const formatBRL = (val: number) =>
    `R$ ${val.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const cashMetrics = useMemo(() => {
    if (!activeCashSession) {
      return {
        cashSales: 0,
        pixSales: 0,
        debitSales: 0,
        creditSales: 0,
        receivableSales: 0,
        totalSalesAllMethods: 0,
        totalSuprimentos: 0,
        totalSangrias: 0,
        expectedCashDrawer: 0
      };
    }

    let cashSales = 0;
    let pixSales = 0;
    let debitSales = 0;
    let creditSales = 0;
    let receivableSales = 0;
    let totalSuprimentos = 0;
    let totalSangrias = 0;

    activeCashSession.movements.forEach((mov) => {
      if (mov.type === 'venda') {
        if (mov.paymentMethod === 'dinheiro') cashSales += mov.amount;
        else if (mov.paymentMethod === 'pix') pixSales += mov.amount;
        else if (mov.paymentMethod === 'debito') debitSales += mov.amount;
        else if (mov.paymentMethod === 'credito') creditSales += mov.amount;
        else if (mov.paymentMethod === 'conta_receber') receivableSales += mov.amount;
      } else if (mov.type === 'suprimento') {
        totalSuprimentos += mov.amount;
      } else if (mov.type === 'sangria') {
        totalSangrias += mov.amount;
      }
    });

    const totalSalesAllMethods = cashSales + pixSales + debitSales + creditSales + receivableSales;
    const expectedCashDrawer =
      activeCashSession.openingBalance + cashSales + totalSuprimentos - totalSangrias;

    return {
      cashSales,
      pixSales,
      debitSales,
      creditSales,
      receivableSales,
      totalSalesAllMethods,
      totalSuprimentos,
      totalSangrias,
      expectedCashDrawer
    };
  }, [activeCashSession]);

  const handleOpenRegisterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseFloat(openBalanceInput.replace(/\./g, '').replace(',', '.'));
    if (isNaN(parsed) || parsed < 0) {
      onToast('Informe um saldo inicial válido para abrir o caixa.', 'info');
      return;
    }
    if (!openOperatorName.trim()) {
      onToast('Informe o nome do operador responsável.', 'info');
      return;
    }
    try {
      localStorage.setItem('sacolao_operador', openOperatorName.trim());
    } catch {
      /* ignora */
    }
    onOpenCashRegister(openOperatorName.trim(), parsed);
    setIsOpenRegisterModalOpen(false);
  };

  const handleMovementSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!movementModalType) return;
    const parsed = parseFloat(movementAmountInput.replace(/\./g, '').replace(',', '.'));
    if (isNaN(parsed) || parsed <= 0) {
      onToast('Informe um valor maior que zero.', 'info');
      return;
    }
    if (!movementDescInput.trim()) {
      onToast('Informe a descrição ou motivo da movimentação.', 'info');
      return;
    }
    if (movementModalType === 'sangria' && parsed > cashMetrics.expectedCashDrawer) {
      onToast('O valor da sangria não pode exceder o saldo atual em dinheiro na gaveta.', 'info');
      return;
    }
    onRegisterCashMovement(movementModalType, parsed, movementDescInput.trim());
    setMovementModalType(null);
    setMovementAmountInput('');
    setMovementDescInput('');
  };

  const handleOpenCloseRegister = () => {
    setCountedCashInput(cashMetrics.expectedCashDrawer.toFixed(2).replace('.', ','));
    setIsCloseRegisterModalOpen(true);
  };

  const handleCloseRegisterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseFloat(countedCashInput.replace(/\./g, '').replace(',', '.'));
    if (isNaN(parsed) || parsed < 0) {
      onToast('Informe o valor contado em dinheiro na gaveta.', 'info');
      return;
    }
    onCloseCashRegister(parsed);
    setIsCloseRegisterModalOpen(false);
  };

  const handleReprintFromSaleId = (saleId?: string) => {
    if (!saleId) return;
    const found = sales.find((s) => s.saleId === saleId);
    if (found) {
      setReprintSale(found);
    } else {
      onToast('Comprovante detalhado não localizado para esta movimentação.', 'info');
    }
  };

  return (
    <section className="space-y-6">
      {/* Active Register Header Card */}
      <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/25 p-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="material-symbols-outlined text-primary text-[22px]">
              account_balance_wallet
            </span>
            <h3 className="text-lg font-bold text-slate-900">
              {activeCashSession ? `${activeCashSession.registerNumber} — Controle de Caixa` : 'Controle de Caixa'}
            </h3>
            <span
              className={`px-2.5 py-0.5 rounded-lg text-xs font-bold border ${
                activeCashSession
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-slate-100 text-slate-700 border-slate-300'
              }`}
            >
              {activeCashSession ? 'Caixa Aberto' : 'Caixa Fechado'}
            </span>
          </div>
          {deviceRegister && onChangeDeviceRegister && (
            <div className="flex items-center gap-2 text-xs md:text-sm text-slate-600 flex-wrap">
              <span>Este computador é o:</span>
              <select
                value={deviceRegister}
                disabled={Boolean(activeCashSession)}
                onChange={(e) => onChangeDeviceRegister(e.target.value)}
                className="px-2 py-1 rounded-lg border border-slate-300 bg-white font-bold text-slate-800 disabled:opacity-60"
                title={activeCashSession ? 'Feche o caixa para trocar' : 'Escolha qual caixa é este computador'}
              >
                {['Caixa 01', 'Caixa 02', 'Caixa 03', 'Caixa 04'].map((n) => (
                  <option key={n} value={n}>
                    {n}
                    {openRegisterNames.includes(n) && n !== deviceRegister ? ' (aberto em outro computador)' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
          {activeCashSession ? (
            <p className="text-xs md:text-sm text-slate-600">
              Operador: <strong className="text-slate-800">{activeCashSession.operatorName}</strong> ·
              Abertura: <span className="font-mono tabular-nums">{activeCashSession.openedAt}</span> ·
              Fundo inicial:{' '}
              <strong className="font-mono tabular-nums text-slate-900">
                {formatBRL(activeCashSession.openingBalance)}
              </strong>
            </p>
          ) : (
            <p className="text-xs md:text-sm text-slate-500">
              Nenhum turno de caixa aberto no momento. Abra o caixa para registrar fundo de troco,
              suprimentos, sangrias e conferir o fechamento.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {activeCashSession ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setMovementAmountInput('');
                  setMovementDescInput('');
                  setMovementModalType('suprimento');
                }}
                className="px-4 py-2.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-xs md:text-sm font-bold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]">add_circle</span>
                <span>Suprimento</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMovementAmountInput('');
                  setMovementDescInput('');
                  setMovementModalType('sangria');
                }}
                className="px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs md:text-sm font-bold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]">remove_circle</span>
                <span>Sangria</span>
              </button>

              <button
                type="button"
                onClick={handleOpenCloseRegister}
                className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs md:text-sm font-bold flex items-center gap-1.5 cursor-pointer transition-colors shadow-sm whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]">lock</span>
                <span>Fechar Caixa</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                setOpenBalanceInput('200,00');
                setIsOpenRegisterModalOpen(true);
              }}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black flex items-center gap-2 cursor-pointer transition-colors shadow-sm whitespace-nowrap shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]">lock_open</span>
              <span>Abrir Caixa</span>
            </button>
          )}
        </div>
      </div>

      {/* Active Session KPI Strip */}
      {activeCashSession && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-surface-container-lowest rounded-xl border border-emerald-200 p-5 shadow-sm">
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-800 mb-1">
              Saldo em Gaveta (Dinheiro)
            </p>
            <p className="text-2xl font-black font-mono tabular-nums text-emerald-700">
              {formatBRL(cashMetrics.expectedCashDrawer)}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Fundo + Vendas Dinheiro + Suprimentos − Sangrias
            </p>
          </div>

          <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/25 p-5 shadow-sm">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
              Total Vendido no Turno
            </p>
            <p className="text-2xl font-black font-mono tabular-nums text-slate-900">
              {formatBRL(cashMetrics.totalSalesAllMethods)}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {activeCashSession.movements.filter((m) => m.type === 'venda').length} vendas
              realizadas neste turno
            </p>
          </div>

          <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/25 p-5 shadow-sm">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
              Suprimentos e Sangrias
            </p>
            <div className="space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-sky-700 font-semibold">Suprimentos (+)</span>
                <span className="font-mono font-bold tabular-nums text-sky-800">
                  {formatBRL(cashMetrics.totalSuprimentos)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-rose-700 font-semibold">Sangrias (−)</span>
                <span className="font-mono font-bold tabular-nums text-rose-700">
                  {formatBRL(cashMetrics.totalSangrias)}
                </span>
              </div>
            </div>
          </div>

          <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/25 p-5 shadow-sm">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
              Recebimentos do Turno
            </p>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-600">Dinheiro</span>
                <span className="font-mono font-bold tabular-nums text-slate-900">
                  {formatBRL(cashMetrics.cashSales)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Pix</span>
                <span className="font-mono font-bold tabular-nums text-slate-900">
                  {formatBRL(cashMetrics.pixSales)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Débito</span>
                <span className="font-mono font-bold tabular-nums text-slate-900">
                  {formatBRL(cashMetrics.debitSales)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Crédito</span>
                <span className="font-mono font-bold tabular-nums text-slate-900">
                  {formatBRL(cashMetrics.creditSales)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Conta a receber</span>
                <span className="font-mono font-bold tabular-nums text-slate-900">
                  {formatBRL(cashMetrics.receivableSales)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Active Session Movements Ledger */}
      {activeCashSession && (
        <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/25 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h4 className="text-base font-bold text-slate-900">Movimentações do Caixa Atual</h4>
            <span className="text-xs font-semibold text-slate-500 tabular-nums">
              {activeCashSession.movements.length} lançamentos
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Data / Hora</th>
                  <th className="py-3 px-4">Tipo</th>
                  <th className="py-3 px-4">Descrição</th>
                  <th className="py-3 px-4">Forma</th>
                  <th className="py-3 px-4 text-right">Valor</th>
                  <th className="py-3 px-4 text-right">Comprovante</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {[...activeCashSession.movements].reverse().map((mov) => {
                  const cfg = MOVEMENT_TYPE_CONFIG[mov.type];
                  return (
                    <tr key={mov.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {mov.timestamp}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-xs font-bold whitespace-nowrap ${cfg.badgeClass}`}
                        >
                          {cfg.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-800 font-medium">{mov.description}</td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {mov.paymentMethod ? PAYMENT_LABELS[mov.paymentMethod] : 'Dinheiro (Gaveta)'}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                          mov.type === 'sangria' ? 'text-rose-700' : 'text-emerald-800'
                        }`}
                      >
                        {cfg.sign} {formatBRL(mov.amount)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {mov.saleId ? (
                          <button
                            type="button"
                            onClick={() => handleReprintFromSaleId(mov.saleId)}
                            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <span className="material-symbols-outlined text-[15px]">print</span>
                            <span>Reimprimir</span>
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Closed Cash Register Sessions History */}
      <div className="bg-surface-container-lowest rounded-xl border border-outline-variant/25 shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h4 className="text-base font-bold text-slate-900">Histórico de Fechamentos de Caixa</h4>
          <span className="text-xs font-semibold text-slate-500 tabular-nums">
            {closedCashSessions.length}{' '}
            {closedCashSessions.length === 1 ? 'fechamento' : 'fechamentos'}
          </span>
        </div>

        {closedCashSessions.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhum fechamento de caixa registrado ainda.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {closedCashSessions.map((session) => {
              const expected = session.expectedClosingCash ?? session.openingBalance;
              const counted = session.countedClosingBalance ?? expected;
              const diff = parseFloat((counted - expected).toFixed(2));
              const isExpanded = expandedClosedSessionId === session.id;

              return (
                <div key={session.id} className="p-4 md:p-5 space-y-3">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">
                          {session.registerNumber} · {session.operatorName}
                        </span>
                        <span className="text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded-md">
                          Fechado
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 font-mono tabular-nums">
                        Abertura: {session.openedAt} · Fechamento: {session.closedAt}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 md:gap-6 text-xs">
                      <div>
                        <span className="text-slate-500 block">Esperado (Gaveta)</span>
                        <span className="font-mono font-bold text-slate-900 tabular-nums text-sm">
                          {formatBRL(expected)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Valor Contado</span>
                        <span className="font-mono font-bold text-slate-900 tabular-nums text-sm">
                          {formatBRL(counted)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Diferença</span>
                        <span
                          className={`font-mono font-black tabular-nums text-sm ${
                            diff === 0
                              ? 'text-emerald-700'
                              : diff > 0
                              ? 'text-sky-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {diff === 0
                            ? 'Sem divergência (R$ 0,00)'
                            : `${diff > 0 ? '+' : ''}${formatBRL(diff)}`}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setExpandedClosedSessionId(isExpanded ? null : session.id)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {isExpanded ? 'Ocultar Movimentos' : 'Ver Movimentos'}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="bg-slate-50 rounded-xl border border-slate-200 p-3 space-y-1.5">
                      {session.movements.map((mov) => (
                        <div
                          key={mov.id}
                          className="flex items-center justify-between text-xs py-1 border-b border-slate-200/60 last:border-0"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-slate-500 tabular-nums shrink-0">
                              {mov.timestamp}
                            </span>
                            <span className="font-bold text-slate-700 shrink-0">
                              {MOVEMENT_TYPE_CONFIG[mov.type].label}:
                            </span>
                            <span className="text-slate-600 truncate">{mov.description}</span>
                          </div>
                          <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                            {formatBRL(mov.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* MODAL: REIMPRIMIR COMPROVANTE A PARTIR DO CAIXA */}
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

      {/* MODAL: ABRIR CAIXA */}
      {isOpenRegisterModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="p-4 bg-emerald-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[22px]">lock_open</span>
                <h3 className="text-lg font-black">Abrir Caixa</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsOpenRegisterModalOpen(false)}
                className="text-white/80 hover:text-white cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <form onSubmit={handleOpenRegisterSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Operador Responsável *
                </label>
                <input
                  type="text"
                  required
                  value={openOperatorName}
                  onChange={(e) => setOpenOperatorName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Fundo de Troco Inicial (R$) *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="200,00"
                  value={openBalanceInput}
                  onChange={(e) => setOpenBalanceInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-lg font-mono font-bold text-right outline-none focus:border-emerald-600"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsOpenRegisterModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold text-sm cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm cursor-pointer"
                >
                  Confirmar Abertura
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: SUPRIMENTO OU SANGRIA */}
      {movementModalType && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div
              className={`p-4 text-white flex items-center justify-between ${
                movementModalType === 'suprimento' ? 'bg-sky-700' : 'bg-rose-700'
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[22px]">
                  {movementModalType === 'suprimento' ? 'add_circle' : 'remove_circle'}
                </span>
                <h3 className="text-lg font-black">
                  {movementModalType === 'suprimento'
                    ? 'Registrar Suprimento (Entrada)'
                    : 'Registrar Sangria (Retirada)'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setMovementModalType(null)}
                className="text-white/80 hover:text-white cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <form onSubmit={handleMovementSubmit} className="p-5 space-y-4">
              {movementModalType === 'sangria' && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center justify-between text-xs">
                  <span className="text-slate-600 font-semibold">Saldo disponível em gaveta:</span>
                  <span className="font-mono font-black text-slate-900 tabular-nums">
                    {formatBRL(cashMetrics.expectedCashDrawer)}
                  </span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Valor (R$) *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="0,00"
                  value={movementAmountInput}
                  onChange={(e) => setMovementAmountInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-lg font-mono font-bold text-right outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Descrição / Motivo *
                </label>
                <input
                  type="text"
                  required
                  placeholder={
                    movementModalType === 'suprimento'
                      ? 'Ex: Reforço de moedas e notas de troco'
                      : 'Ex: Pagamento de frete ou depósito bancário'
                  }
                  value={movementDescInput}
                  onChange={(e) => setMovementDescInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMovementModalType(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold text-sm cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className={`px-5 py-2 rounded-xl text-white font-black text-sm cursor-pointer ${
                    movementModalType === 'suprimento'
                      ? 'bg-sky-700 hover:bg-sky-800'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  Confirmar {movementModalType === 'suprimento' ? 'Suprimento' : 'Sangria'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: FECHAR CAIXA (CONFERÊNCIA) */}
      {isCloseRegisterModalOpen && activeCashSession && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[22px]">lock</span>
                <h3 className="text-lg font-black">
                  Fechamento de {activeCashSession.registerNumber}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCloseRegisterModalOpen(false)}
                className="text-white/80 hover:text-white cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <form onSubmit={handleCloseRegisterSubmit} className="p-5 space-y-4">
              <div className="bg-slate-50 rounded-xl border border-slate-200 p-4 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">Fundo Inicial (Abertura):</span>
                  <span className="font-mono font-bold tabular-nums text-slate-900">
                    {formatBRL(activeCashSession.openingBalance)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Vendas em Dinheiro:</span>
                  <span className="font-mono font-bold tabular-nums text-emerald-700">
                    + {formatBRL(cashMetrics.cashSales)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Suprimentos:</span>
                  <span className="font-mono font-bold tabular-nums text-sky-700">
                    + {formatBRL(cashMetrics.totalSuprimentos)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Sangrias:</span>
                  <span className="font-mono font-bold tabular-nums text-rose-700">
                    − {formatBRL(cashMetrics.totalSangrias)}
                  </span>
                </div>
                <div className="border-t border-slate-300 pt-2 flex justify-between text-sm font-black">
                  <span className="text-slate-900">Saldo Esperado em Dinheiro:</span>
                  <span className="font-mono tabular-nums text-emerald-800">
                    {formatBRL(cashMetrics.expectedCashDrawer)}
                  </span>
                </div>
              </div>

              <div className="bg-slate-50 rounded-xl border border-slate-200 p-3 flex flex-wrap justify-between gap-3 text-xs">
                <span>
                  Pix: <strong className="font-mono">{formatBRL(cashMetrics.pixSales)}</strong>
                </span>
                <span>
                  Débito: <strong className="font-mono">{formatBRL(cashMetrics.debitSales)}</strong>
                </span>
                <span>
                  Crédito:{' '}
                  <strong className="font-mono">{formatBRL(cashMetrics.creditSales)}</strong>
                </span>
                <span>
                  Conta a receber:{' '}
                  <strong className="font-mono">{formatBRL(cashMetrics.receivableSales)}</strong>
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Valor Contado na Gaveta (Dinheiro em R$) *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={countedCashInput}
                  onChange={(e) => setCountedCashInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border-2 border-emerald-500 text-xl font-mono font-black text-right outline-none"
                />
                {(() => {
                  const counted = parseFloat(countedCashInput.replace(/\./g, '').replace(',', '.'));
                  if (isNaN(counted)) return null;
                  const diff = parseFloat((counted - cashMetrics.expectedCashDrawer).toFixed(2));
                  return (
                    <p
                      className={`text-xs font-bold mt-1.5 font-mono tabular-nums ${
                        diff === 0
                          ? 'text-emerald-700'
                          : diff > 0
                          ? 'text-sky-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {diff === 0
                        ? 'Conferência exata: R$ 0,00 de diferença.'
                        : diff > 0
                        ? `Sobra de caixa: +${formatBRL(diff)}`
                        : `Falta (quebra) de caixa: ${formatBRL(diff)}`}
                    </p>
                  );
                })()}
              </div>

              <div className="pt-2 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setIsCloseRegisterModalOpen(false)}
                  className="py-2.5 px-4 rounded-xl border border-slate-300 text-slate-700 font-bold text-sm cursor-pointer"
                >
                  Voltar
                </button>
                <button
                  type="submit"
                  className="py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-black text-sm cursor-pointer"
                >
                  Confirmar Fechamento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
