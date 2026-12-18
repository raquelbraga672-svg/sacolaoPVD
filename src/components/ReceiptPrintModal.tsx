/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { CompletedSale, PaymentMethodType } from '../types';

interface ReceiptPrintModalProps {
  sale: CompletedSale;
  title?: string;
  closeLabel?: string;
  printLabel?: string;
  closeIcon?: string;
  isReprint?: boolean;
  onClose: () => void;
}

// Dados da loja que saem no topo do comprovante (edite aqui se mudar algo)
const STORE = {
  name: 'Sacolão Pimp',
  place: 'Shopping das Hotaliças',
  address: 'Euclides Barroso, 1453 - Santa Luzia, CANINDÉ/CE',
  cnpj: '19.462.202/0001-83',
  ie: '067159435',
  phone: '(85) 99645-0084'
};

const PAYMENT_METHOD_LABELS: Record<PaymentMethodType, string> = {
  dinheiro: 'DINHEIRO',
  pix: 'PIX',
  debito: 'CARTÃO DÉBITO',
  credito: 'CARTÃO CRÉDITO',
  conta_receber: 'CONTA A RECEBER'
};

// Largura do papel de cada computador (80 mm ou 58 mm), lembrada neste navegador
const PAPER_KEY = 'sacolao_papel_mm';
const readPaper = (): 80 | 58 => {
  try {
    return localStorage.getItem(PAPER_KEY) === '58' ? 58 : 80;
  } catch {
    return 80;
  }
};

// Largura útil do comprovante de 58 mm (ajuste fino por computador)
const WIDTH_KEY = 'sacolao_largura_58_mm';
const readWidth = (): number => {
  try {
    const v = Number(localStorage.getItem(WIDTH_KEY));
    return v >= 34 && v <= 56 ? v : 44;
  } catch {
    return 44;
  }
};

const money = (n: number) => (Number(n) || 0).toFixed(2).replace('.', ',');

// 1,485  |  0,97  |  1  (até 3 casas, sem zeros sobrando)
const qty = (n: number) => String(Number((Number(n) || 0).toFixed(3))).replace('.', ',');

// "14/12/2026 16:40:12" -> "14/12/26 16:40"
const shortStamp = (ts: string) => {
  const m = /^(\d{2}\/\d{2})\/\d{2}(\d{2})\s+(\d{2}:\d{2})/.exec(ts || '');
  return m ? `${m[1]}/${m[2]} ${m[3]}` : ts;
};

export default function ReceiptPrintModal({
  sale,
  title = 'Comprovante de Venda',
  closeLabel = 'Fechar',
  printLabel = 'Imprimir',
  closeIcon = 'close',
  isReprint = false,
  onClose
}: ReceiptPrintModalProps) {
  const [paper, setPaper] = useState<80 | 58>(readPaper);
  const narrow = paper === 58;
  const [widthMm, setWidthMm] = useState<number>(readWidth);
  const changeWidth = (mm: number) => {
    const v = Math.min(56, Math.max(34, mm));
    setWidthMm(v);
    try {
      localStorage.setItem(WIDTH_KEY, String(v));
    } catch {
      /* vale só até recarregar */
    }
  };
  const changePaper = (mm: 80 | 58) => {
    setPaper(mm);
    try {
      localStorage.setItem(PAPER_KEY, String(mm));
    } catch {
      /* sem armazenamento: vale só até recarregar */
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-300 w-full max-w-md overflow-hidden flex flex-col max-h-[92vh]">
        {/* Papel de 80 ou 58 mm, letras pequenas e tudo em preto para a térmica */}
        <style>{`
          .recibo { width: ${narrow ? Math.round(widthMm * 3.78) : 302}px; margin: 0 auto; box-sizing: border-box; font-family: Arial, Helvetica, sans-serif; font-size: ${narrow ? 11 : 10}px; line-height: 1.25; color: #000; }
          .recibo .linha { border-top: 1px dashed #000; margin: 4px 0; }
          .recibo .cab { text-align: center; }
          .recibo .nome { font-size: 13px; font-weight: 700; }
          .recibo .item { display: grid; grid-template-columns: 46px 1fr 36px 40px; column-gap: 4px; align-items: start; }
          .recibo .item .d { overflow-wrap: anywhere; }
          .recibo .item2 { display: grid; grid-template-columns: 1fr 42px 50px; column-gap: 4px; }
          .recibo .n { text-align: right; font-variant-numeric: tabular-nums; }
          .recibo .par { display: flex; justify-content: space-between; gap: 8px; font-variant-numeric: tabular-nums; }
          .recibo .forte { font-weight: 700; }
          @media print {
            @page { size: ${paper}mm auto; margin: ${narrow ? 0 : 2}mm; }
            .printable-receipt { padding: 0 !important; }
            .recibo { width: ${narrow ? `${widthMm}mm` : '100%'} !important; margin: 0 !important; }
            .printable-receipt, .printable-receipt * {
              color: #000 !important;
              background: transparent !important;
              font-weight: 400 !important;
              -webkit-text-stroke: ${narrow ? 0.6 : 0.35}px #000;
              -webkit-print-color-adjust: exact;
              print-color-adjust: exact;
            }
            .recibo .forte, .recibo .nome { font-weight: 700 !important; -webkit-text-stroke: ${narrow ? 0.8 : 0.5}px #000; }
          }
        `}</style>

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

        {/* Comprovante (é isto que vai para a impressora) */}
        <div className="printable-receipt p-4 overflow-y-auto bg-slate-50 border-b border-slate-200">
          <div className="recibo bg-white">
            <div className="cab">
              <div className="nome">{STORE.name}</div>
              <div>{STORE.place}</div>
              <div>{STORE.address}</div>
              <div>
                CNPJ: {STORE.cnpj} IE: {STORE.ie}
              </div>
              <div>FONE: {STORE.phone}</div>
            </div>

            <div className="linha" />

            <div className="par">
              <span>{sale.customerName ? sale.customerName.toUpperCase() : 'CONSUMIDOR NÃO IDENTIFICADO'}</span>
              <span>{shortStamp(sale.timestamp)}</span>
            </div>
            {isReprint && <div>— 2ª VIA / REIMPRESSÃO —</div>}

            <div className="linha" />

            {narrow ? (
              <div className="item2 forte">
                <span>QTD UN</span>
                <span className="n">UNIT.</span>
                <span className="n">TOTAL</span>
              </div>
            ) : (
              <div className="item forte">
                <span>QTD UN</span>
                <span>DESCRIÇÃO</span>
                <span className="n">UNIT.</span>
                <span className="n">TOTAL</span>
              </div>
            )}
            <div className="linha" />

            {sale.items.map((item, i) =>
              narrow ? (
                <div key={`${sale.id}-item-${i}`}>
                  <div className="d">{item.productName.toUpperCase()}</div>
                  <div className="item2">
                    <span>
                      {qty(item.quantity)} {item.unitType === 'kg' ? 'KG' : 'UN'}
                    </span>
                    <span className="n">{money(item.unitPrice)}</span>
                    <span className="n">{money(item.total)}</span>
                  </div>
                </div>
              ) : (
              <div key={`${sale.id}-item-${i}`} className="item">
                <span>
                  {qty(item.quantity)} {item.unitType === 'kg' ? 'KG' : 'UN'}
                </span>
                <span className="d">{item.productName.toUpperCase()}</span>
                <span className="n">{money(item.unitPrice)}</span>
                <span className="n">{money(item.total)}</span>
              </div>
              )
            )}

            <div className="linha" />

            <div className="par">
              <span>Total Bruto dos Itens</span>
              <span>{money(sale.subtotal)}</span>
            </div>
            <div className="par">
              <span>Desconto sobre Itens</span>
              <span>{money(sale.discount)}</span>
            </div>
            <div className="par">
              <span>Acréscimo sobre Itens</span>
              <span>0,00</span>
            </div>
            <div className="par forte" style={{ fontSize: '12px' }}>
              <span>Valor Total R$</span>
              <span>{money(sale.total)}</span>
            </div>
            <div className="par">
              <span>{PAYMENT_METHOD_LABELS[sale.paymentMethod]}</span>
              <span>{money(sale.cashReceived !== undefined ? sale.cashReceived : sale.total)}</span>
            </div>
            {sale.paymentMethod === 'dinheiro' && (
              <div className="par">
                <span>Troco R$</span>
                <span>{money(sale.change || 0)}</span>
              </div>
            )}

            <div className="linha" />

            <div className="cab">
              <div>OBRIGADO E VOLTE SEMPRE!</div>
              <div style={{ fontSize: '8px' }}>Este comprovante não possui valor fiscal</div>
            </div>

            {sale.customerAddress && (
              <>
                <div className="linha" />
                <div>ENDEREÇO: {sale.customerAddress}</div>
              </>
            )}
          </div>
        </div>

        {/* Largura do papel desta impressora */}
        <div className="px-4 pt-3 bg-white flex items-center justify-between gap-3 no-print">
          <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">Papel deste computador</span>
          <div className="flex gap-1 bg-slate-100 p-1 rounded-lg">
            {([80, 58] as const).map((mm) => (
              <button
                key={mm}
                type="button"
                onClick={() => changePaper(mm)}
                className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer ${
                  paper === mm ? 'bg-white text-emerald-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {mm} mm
              </button>
            ))}
          </div>
        </div>

        {narrow && (
          <div className="px-4 pt-2 bg-white flex items-center justify-between gap-3 no-print">
            <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">
              Largura do texto (se cortar, diminua)
            </span>
            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
              <button
                type="button"
                onClick={() => changeWidth(widthMm - 2)}
                className="w-8 py-1 rounded-md text-sm font-black text-slate-700 hover:bg-white cursor-pointer"
                aria-label="Diminuir largura"
              >
                -
              </button>
              <span className="px-2 text-xs font-bold tabular-nums text-slate-800">{widthMm} mm</span>
              <button
                type="button"
                onClick={() => changeWidth(widthMm + 2)}
                className="w-8 py-1 rounded-md text-sm font-black text-slate-700 hover:bg-white cursor-pointer"
                aria-label="Aumentar largura"
              >
                +
              </button>
            </div>
          </div>
        )}

        {/* Actions: Print and Close */}
        <div className="p-4 bg-white grid grid-cols-2 gap-3 no-print">
          <button
            type="button"
            onClick={() => window.print()}
            className="py-3 px-4 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-800 font-bold text-base flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            <span className="material-symbols-outlined text-[20px]">print</span>
            <span>{printLabel}</span>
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
