/**
 * The waiting room opens this long before ticket sales do. If people could join weeks earlier,
 * many would not be there when their turn comes, and everyone behind them would wait for nothing.
 */
const OPENS_BEFORE_SALE_MS = 60 * 60 * 1000;

export function waitingRoomOpensAt(salesOpenAt: Date): Date {
  return new Date(salesOpenAt.getTime() - OPENS_BEFORE_SALE_MS);
}
