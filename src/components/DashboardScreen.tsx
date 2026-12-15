/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { CompletedSale, CashRegisterSession } from '../types';
import CaixaPanel from './CaixaPanel';

interface DashboardScreenProps {
  stats: {
    soldToday: number;
    soldThisMonth: number;
    estimatedProfit: number;
  };
  sales: CompletedSale[];
  activeCashSession: CashRegisterSession | null;
  closedCashSessions: CashRegisterSession[];
  onOpenCashRegister: (operatorName: string, openingBalance: number) => void;
  deviceRegister?: string;
  onChangeDeviceRegister?: (name: string) => void;
  openRegisterNames?: string[];
  onRegisterCashMovement: (type: 'suprimento' | 'sangria', amount: number, description: string) => void;
  onCloseCashRegister: (countedCash: number) => void;
  onNavigate: (tab: string, productId?: string | null, filterType?: string | null) => void;
  onToast: (msg: string, type: 'success' | 'info') => void;
}

export default function DashboardScreen({
  stats,
  sales,
  activeCashSession,
  closedCashSessions,
  onOpenCashRegister,
  deviceRegister,
  onChangeDeviceRegister,
  openRegisterNames,
  onRegisterCashMovement,
  onCloseCashRegister,
  onNavigate,
  onToast
}: DashboardScreenProps) {
  // Format currency
  const formatCurrency = (val: number) => {
    return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  };

  return (
    <div className="space-y-6 md:space-y-8 p-6 animate-fade-in">
      {/* Welcome Section */}
      <section>
        <h2 className="font-sans text-headline-lg text-on-surface font-semibold tracking-tight">
          Painel do Caixa
        </h2>
        <p className="font-sans text-body-md text-on-surface-variant">
          Acompanhe o resumo financeiro e controle a abertura e o fechamento do caixa.
        </p>
      </section>

      {/* Resumo Financeiro Bento Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Vendido Hoje */}
        <div className="bg-surface-container-lowest p-6 rounded-xl shadow-sm border border-outline-variant/20 flex flex-col justify-between hover:-translate-y-1 transition-all duration-300">
          <div className="flex justify-between items-start mb-md">
            <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
              <span className="material-symbols-outlined text-primary text-2xl">trending_up</span>
            </div>
          </div>
          <div>
            <p className="font-sans text-xs text-on-surface-variant font-bold uppercase tracking-wider mb-1">
              Vendido Hoje
            </p>
            <h3 className="font-sans text-headline-lg font-bold text-on-surface tabular-nums">
              {formatCurrency(stats.soldToday)}
            </h3>
          </div>
        </div>

        {/* Vendas do Mês */}
        <div className="bg-surface-container-lowest p-6 rounded-xl shadow-sm border border-outline-variant/20 flex flex-col justify-between hover:-translate-y-1 transition-all duration-300">
          <div className="flex justify-between items-start mb-md">
            <div className="w-12 h-12 rounded-full bg-secondary/10 flex items-center justify-center">
              <span className="material-symbols-outlined text-secondary text-2xl">calendar_today</span>
            </div>
          </div>
          <div>
            <p className="font-sans text-xs text-on-surface-variant font-bold uppercase tracking-wider mb-1">
              Vendas do Mês
            </p>
            <h3 className="font-sans text-headline-lg font-bold text-on-surface tabular-nums">
              {formatCurrency(stats.soldThisMonth)}
            </h3>
          </div>
        </div>

        {/* Lucro Estimado */}
        <div className="bg-surface-container-lowest p-6 rounded-xl shadow-sm border border-outline-variant/20 flex flex-col justify-between hover:-translate-y-1 transition-all duration-300">
          <div className="flex justify-between items-start mb-md">
            <div className="w-12 h-12 rounded-full bg-tertiary/10 flex items-center justify-center">
              <span className="material-symbols-outlined text-tertiary text-2xl">account_balance_wallet</span>
            </div>
          </div>
          <div>
            <p className="font-sans text-xs text-on-surface-variant font-bold uppercase tracking-wider mb-1">
              Lucro Estimado
            </p>
            <h3 className="font-sans text-headline-lg font-bold text-on-surface tabular-nums">
              {formatCurrency(stats.estimatedProfit)}
            </h3>
          </div>
        </div>
      </div>

      {/* Controle Completo de Caixa na Aba Dashboard */}
      <CaixaPanel
        sales={sales}
        activeCashSession={activeCashSession}
        closedCashSessions={closedCashSessions}
        onOpenCashRegister={onOpenCashRegister}
        deviceRegister={deviceRegister}
        onChangeDeviceRegister={onChangeDeviceRegister}
        openRegisterNames={openRegisterNames}
        onRegisterCashMovement={onRegisterCashMovement}
        onCloseCashRegister={onCloseCashRegister}
        onToast={onToast}
      />

      {/* Expiring Products Alert */}
      <div className="bg-error-container/20 p-5 rounded-xl border border-error-container/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 rounded-full bg-error flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-white text-[20px]">event_busy</span>
          </div>
          <div>
            <h4 className="font-sans text-label-md text-error font-bold">Produtos Vencendo</h4>
            <p className="font-sans text-body-sm text-on-surface-variant">
              3 itens de laticínios vencem em menos de 48h.
            </p>
          </div>
        </div>
        <button
          onClick={() => onNavigate('estoque', null, 'vencendo')}
          className="text-error font-bold text-xs flex items-center gap-1 hover:underline cursor-pointer shrink-0"
        >
          Auditar Agora <span className="material-symbols-outlined text-sm">arrow_forward</span>
        </button>
      </div>
    </div>
  );
}
