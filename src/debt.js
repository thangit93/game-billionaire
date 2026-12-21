export const OVERDRAFT_ROUNDS = 3;

export const availableCash = (player) => Math.max(0, player.cash);

export function validCashBalance(player, round) {
  if (!Number.isSafeInteger(player.cash)) return false;
  if (player.cash >= 0) return player.overdraftUntil === undefined;
  return !player.out && Number.isSafeInteger(player.overdraftUntil) &&
    player.overdraftUntil >= round && player.overdraftUntil <= round + OVERDRAFT_ROUNDS;
}

export function debtShortfall(game) {
  const { debt } = game;
  if (!debt) return 0;
  // An overdue overdraft is already carried in the player's negative cash balance.
  const payment = debt.overdraft ? 0 : debt.amount;
  return Math.max(0, payment - game.players[debt.payer].cash);
}
