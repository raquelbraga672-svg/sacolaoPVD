/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { CompletedSale, PaymentMethodType } from '../types';

interface ReceiptPrintModalProps {
  sale: CompletedSale;
  title?: string;
  closeLabel?: string;
  closeIcon?: string;
  isReprint?: boolean;
  onClose: () => void;
}

const PAYMENT_METHOD_LABELS: Record<PaymentMethodType, string> = {
  dinheiro: 'Dinheiro',
  pix: 'Pix',
  debito: 'Cartão Débito',
  credito: 'Cartão Crédito'
};

export default function ReceiptPrintModal({
  sale,
  title = 'Comprovante de Venda',
  closeLabel = 'Fechar',
  closeIcon = 'close',
  isReprint = false,
  onClose
}: ReceiptPrintModalProps) {
  return (
    <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-300 w-full max-w-lg overflow-hidden flex flex-col max-h-[92vh]">
        {/* Tamanho do papel na impressão: bobina de 80 mm (mude para 58mm se a sua for menor) */}
        <style>{`@media print {
          @page { size: 80mm auto; margin: 2mm; }
          .printable-receipt, .printable-receipt * {
            color: #000 !important;
            background: transparent !important;
            font-weight: 700 !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .printable-receipt h3 { font-weight: 900 !important; }
        }`}</style>

        {/* Header */}
        <div className="p-4 bg-emerald-700 text-white flex items-center justify-between no-print">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[24px]">
              {isReprint ? 'print' : 'task_alt'}
            </span>
            <span className="text-lg font-black uppercase">{title}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white cursor-pointer"
            aria-label="Fechar comprovante"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        {/* Printable Receipt Paper Container */}
        <div className="printable-receipt p-6 overflow-y-auto space-y-4 font-mono text-xs bg-slate-50 border-b border-slate-200">
          {/* Receipt Header */}
          <div className="text-center border-b border-dashed border-slate-400 pb-3 space-y-1 font-sans">
            <h3 className="text-2xl font-black text-slate-900 tracking-tight">Sacolão PIMP</h3>
            <p className="text-xs text-slate-600 font-semibold uppercase">Hortifrúti e Alimentos Frescos</p>
            <p className="text-[11px] text-slate-500">Tel: (85) 99645-0084</p>
            <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-1">
              Data/Hora: {sale.timestamp}
            </p>
            {isReprint && (
              <p className="text-[11px] font-bold text-slate-700 uppercase tracking-wider pt-0.5">
                — 2ª Via / Reimpressão —
              </p>
            )}
            {sale.customerName && (
              <p className="text-xs font-bold text-emerald-800 mt-1">
                Cliente: {sale.customerName}
              </p>
            )}
          </div>

          {/* Items List */}
          <div className="space-y-1.5 py-1">
            <div className="flex justify-between font-bold text-slate-700 border-b border-slate-300 pb-1">
              <span>ITEM / DESCRIÇÃO</span>
              <span>TOTAL</span>
            </div>
            {sale.items.map((item, i) => (
              <div key={`${sale.id}-item-${i}`} className="flex justify-between text-slate-800 gap-3">
                <div className="min-w-0">
                  <span className="font-bold">
                    {i + 1}. {item.productName}
                  </span>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    {item.quantity} {item.unitType} × R$ {item.unitPrice.toFixed(2).replace('.', ',')}
                  </div>
                </div>
                <span className="font-bold tabular-nums shrink-0">
                  R$ {item.total.toFixed(2).replace('.', ',')}
                </span>
              </div>
            ))}
          </div>

          {/* Totals & Payments */}
          <div className="border-t border-dashed border-slate-400 pt-3 space-y-1 font-sans">
            <div className="flex justify-between text-sm">
              <span className="text-slate-600">Subtotal:</span>
              <span className="font-mono font-bold tabular-nums">
                R$ {sale.subtotal.toFixed(2).replace('.', ',')}
              </span>
            </div>
            {sale.discount > 0 && (
              <div className="flex justify-between text-sm text-emerald-700">
                <span>Desconto:</span>
                <span className="font-mono font-bold tabular-nums">
                  -R$ {sale.discount.toFixed(2).replace('.', ',')}
                </span>
              </div>
            )}
            <div className="flex justify-between text-xl font-black text-slate-900 pt-1 border-t border-slate-300">
              <span>TOTAL PAGO:</span>
              <span className="font-mono text-emerald-800 tabular-nums">
                R$ {sale.total.toFixed(2).replace('.', ',')}
              </span>
            </div>

            <div className="text-xs text-slate-600 pt-2 space-y-0.5">
              <p>
                Forma de pagamento:{' '}
                <strong className="uppercase">{PAYMENT_METHOD_LABELS[sale.paymentMethod]}</strong>
              </p>
              {sale.cashReceived !== undefined && (
                <p className="tabular-nums">
                  Valor entregue: R$ {sale.cashReceived.toFixed(2).replace('.', ',')} | Troco: R${' '}
                  {(sale.change || 0).toFixed(2).replace('.', ',')}
                </p>
              )}
            </div>
          </div>

          {/* Required Legal Disclaimer */}
          <div className="border-t-2 border-slate-300 pt-3 pb-1 text-center font-sans">
            <p className="text-xs font-black text-slate-700 uppercase tracking-wide">
              Este comprovante não possui valor fiscal
            </p>
            <p className="text-[10px] text-slate-500 mt-0.5">
              Agradecemos a sua preferência! Volte sempre ao Sacolão PIMP.
            </p>
          </div>
        </div>

        {/* Actions: Print and Close */}
        <div className="p-4 bg-white grid grid-cols-2 gap-3 no-print">
          <button
            type="button"
            onClick={() => window.print()}
            className="py-3 px-4 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-800 font-bold text-base flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            <span className="material-symbols-outlined text-[20px]">print</span>
            <span>Imprimir</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-base flex items-center justify-center gap-2 cursor-pointer shadow-md whitespace-nowrap shrink-0"
          >
            <span className="material-symbols-outlined text-[20px]">{closeIcon}</span>
            <span>{closeLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
