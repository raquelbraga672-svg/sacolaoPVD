/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Product, DailyRevenue, Customer, CompletedSale, CashRegisterSession, DashboardStats } from './types';

export const INITIAL_PRODUCTS: Product[] = [];

export const INITIAL_STATS: DashboardStats = {
  soldToday: 0,
  soldThisMonth: 0,
  estimatedProfit: 0
};

export const INITIAL_REVENUE: DailyRevenue[] = [
  { day: 'Seg', amount: 0 },
  { day: 'Ter', amount: 0 },
  { day: 'Qua', amount: 0 },
  { day: 'Qui', amount: 0 },
  { day: 'Sex', amount: 0 },
  { day: 'Sáb', amount: 0 },
  { day: 'Dom', amount: 0 }
];

export const INITIAL_CUSTOMERS: Customer[] = [];

export const INITIAL_SALES: CompletedSale[] = [];

export const INITIAL_CASH_SESSION: CashRegisterSession | null = null;

export const INITIAL_CLOSED_SESSIONS: CashRegisterSession[] = [];
