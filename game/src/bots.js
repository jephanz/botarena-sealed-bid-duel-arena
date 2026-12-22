// BotArena reference bots: defineBot(name, version, strategy) and the deterministic referenceBots list.
// A bot is a plain object whose bid(visibleState) returns one hidden integer bid, or null to pass.
// visibleState: { leg, seat, orderIndex, ordersLeft, size, ceiling, cost, capacityLeft, score, rng }.

export function defineBot(name, version, description, strategy) {
  return Object.freeze({
    name,
    version,
    description,
    bid(visibleState) {
      return strategy(visibleState);
    },
  });
}

function canBid(state) {
  return state.capacityLeft >= state.size && state.ceiling > state.cost;
}

function clampBid(state, desired) {
  if (!canBid(state)) return null;
  const bid = Math.min(state.ceiling, Math.max(state.cost + 1, Math.round(desired)));
  return bid > state.cost ? bid : null;
}

function headroom(state) {
  return state.ceiling - state.cost;
}

// Sprint: bids cost+1 on almost everything to win volume early, accepting razor-thin profit.
export const sprintBot = defineBot('Sprint', 'v1', 'Low bids, high volume: cost+1, burns capacity early.', (state) => {
  if (!canBid(state)) return null;
  if (state.size >= 4 && headroom(state) < 3) return null;
  return clampBid(state, state.cost + (headroom(state) >= 7 ? 2 : 1));
});

// Marge: bids for margin, only plays when the ceiling leaves real profit, prices near the ceiling.
export const margeBot = defineBot('Marge', 'v1', 'Margin first: passes thin orders, bids ~65% of the headroom.', (state) => {
  if (!canBid(state)) return null;
  if (headroom(state) < 4) return null;
  return clampBid(state, state.cost + Math.ceil(headroom(state) * 0.65));
});

// Taktik v1: adapts to remaining capacity vs orders left, but uses one blunt scarcity curve.
export const taktikV1Bot = defineBot('Taktik v1', 'v1', 'Adaptive v1: scarcity curve on capacity/orders left, no size filter.', (state) => {
  if (!canBid(state)) return null;
  const capacityPerOrder = state.capacityLeft / state.ordersLeft;
  if (capacityPerOrder < 0.45 && headroom(state) < 5) return null;
  const fraction = capacityPerOrder > 1.4 ? 0.18 : capacityPerOrder > 0.9 ? 0.34 : 0.55;
  return clampBid(state, state.cost + Math.max(1, Math.ceil(headroom(state) * fraction)));
});

// Taktik v2: v1 plus profit-per-unit filter, big-order preference, and a late-game capacity dump.
export const taktikV2Bot = defineBot('Taktik v2', 'v2', 'Adaptive v2: profit/unit filter, size preference, late capacity dump.', (state) => {
  if (!canBid(state)) return null;
  const room = headroom(state);
  const profitPerUnit = room / state.size;
  const capacityPerOrder = state.capacityLeft / state.ordersLeft;
  const lateGame = state.ordersLeft <= Math.max(3, Math.floor(state.capacityLeft / 2));
  if (!lateGame && profitPerUnit < 0.9 && state.ordersLeft > 8) return null;
  if (!lateGame && capacityPerOrder < 0.5 && profitPerUnit < 1.6) return null;
  if (lateGame) return clampBid(state, state.cost + Math.max(1, Math.ceil(room * 0.3)));
  let fraction = capacityPerOrder > 1.4 ? 0.24 : capacityPerOrder > 0.9 ? 0.4 : 0.58;
  if (state.size >= 3) fraction -= 0.06;
  if (state.size === 1) fraction += 0.08;
  return clampBid(state, state.cost + Math.max(1, Math.ceil(room * fraction)));
});

// Zufall-fix: seeded pseudo-random bids (the rng stream is fixed by seed+leg+seat, so replays match).
export const zufallFixBot = defineBot('Zufall-fix', 'v1', 'Seeded pseudo-random: 20% pass, else uniform bid above cost.', (state) => {
  if (!canBid(state)) return null;
  const roll = state.rng();
  if (roll < 0.2) return null;
  const span = state.ceiling - state.cost;
  return clampBid(state, state.cost + 1 + Math.floor(state.rng() * span));
});

export const referenceBots = Object.freeze([sprintBot, margeBot, taktikV1Bot, taktikV2Bot, zufallFixBot]);

export function botByName(name) {
  return referenceBots.find((bot) => bot.name === name) ?? referenceBots[0];
}
