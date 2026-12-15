/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { CompletedSale, CashRegisterSession } from '../types';
import CaixaPanel from './CaixaPanel';
import FinanceiroScreen from './FinanceiroScreen';

interface DashboardScreenProps {
  sales: CompletedSale[];
  activeCashSession: CashRegisterSession | null;
  closedCashSessions: CashRegisterSession[];
  onOpenCashRegister: (operatorName: string, openingBalance: number) => void;
  deviceRegister?: string;
  onChangeDeviceRegister?: (name: string) => void;
  openRegisterNames?: string[];
  onRegisterCashMovement: (type: 'suprimento' | 'sangria', amount: number, description: string) => void;
  onCloseCashRegister: (countedCash: number) => void;
  currentCartCount: number;
  onDuplicateSale: (sale: CompletedSale, mode: 'replace' | 'append') => void;
  onNavigate: (tab: string, productId?: string | null, filterType?: string | null) => void;
  onToast: (msg: string, type: 'success' | 'info') => void;
}

export default function DashboardScreen({
  sales,
  activeCashSession,
  closedCashSessions,
  onOpenCashRegister,
  deviceRegister,
  onChangeDeviceRegister,
  openRegisterNames,
  onRegisterCashMovement,
  onCloseCashRegister,
  currentCartCount,
  onDuplicateSale,
  onNavigate,
  onToast
}: DashboardScreenProps) {
  const [view, setView] = useState<'caixa' | 'financeiro'>('caixa');

  return (
    <div className="space-y-4 md:space-y-5 p-4 md:p-6 animate-fade-in">
      <div className="flex gap-2">
        {([
          { id: 'caixa', label: 'Caixa' },
          { id: 'financeiro', label: 'Financeiro (vendas feitas)' }
        ] as const).map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => setView(opt.id)}
            className={`px-4 py-2 rounded-xl text-sm font-bold cursor-pointer transition-colors ${
              view === opt.id
                ? 'bg-primary text-white shadow-sm'
                : 'bg-white text-on-surface-variant border border-outline-variant/40 hover:bg-surface-container-high'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {view === 'caixa' ? (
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
      ) : (
        <FinanceiroScreen
          sales={sales}
          currentCartCount={currentCartCount}
          onDuplicateSale={onDuplicateSale}
          onNavigate={onNavigate}
        />
      )}
    </div>
  );
}
