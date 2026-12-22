// BotArena engine: createDuelLog, hashDuelLog, explainOrder, exportDuelLogJson, importDuelLogJson.
// Sealed-bid delivery duel: 30 orders, 24 capacity per bot per leg, cost 3/unit, two legs, seats swapped.
// Fixed tie-break: Seat A (the left seat) wins equal valid bids, in both legs.

export const DUEL_RULES = Object.freeze({
  ordersPerLeg: 30,
  legs: 2,
  capacityPerLeg: 24,
  costPerUnit: 3,
  minSize: 1,
  maxSize: 5,
  minCeiling: 8,
  maxCeiling: 28,
  seatPriority: 'A',
  seatPriorityLabel: 'Seat A (left) wins ties',
});

export function seedToUint32(seed) {
  const text = String(seed ?? '0');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function makeRng(seed) {
  let a = seedToUint32(seed) || 2654435769;
  return function nextRandom() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateOrders(seed) {
  const rng = makeRng(`botarena-orders:${seed}`);
  const orders = [];
  for (let i = 0; i < DUEL_RULES.ordersPerLeg; i++) {
    const size = DUEL_RULES.minSize + Math.floor(rng() * DUEL_RULES.maxSize);
    const ceiling = DUEL_RULES.minCeiling
      + Math.floor(rng() * (DUEL_RULES.maxCeiling - DUEL_RULES.minCeiling + 1));
    orders.push({ index: i + 1, size, ceiling, cost: size * DUEL_RULES.costPerUnit });
  }
  return orders;
}

export function validateBid(bid, visibleState) {
  if (bid === null || bid === undefined || bid === 'pass') {
    return { bid: null, valid: false, passed: true, reason: 'pass' };
  }
  if (!Number.isInteger(bid)) {
    return { bid: null, valid: false, passed: false, reason: 'not an integer' };
  }
  if (visibleState.capacityLeft < visibleState.size) {
    return { bid, valid: false, passed: false, reason: 'not enough capacity' };
  }
  if (bid <= visibleState.cost) {
    return { bid, valid: false, passed: false, reason: `bid must exceed cost ${visibleState.cost}` };
  }
  if (bid > visibleState.ceiling) {
    return { bid, valid: false, passed: false, reason: `bid exceeds ceiling ${visibleState.ceiling}` };
  }
  return { bid, valid: true, passed: false, reason: 'valid' };
}

function askBot(bot, visibleState) {
  let raw;
  try {
    raw = bot.bid(visibleState);
  } catch {
    raw = null;
  }
  return { bot: bot.name, ...validateBid(raw, visibleState) };
}

function decideOrder(order, seatA, seatB) {
  const a = seatA.result;
  const b = seatB.result;
  if (a.valid && b.valid) {
    if (a.bid < b.bid) return { winnerSeat: 'A', reasonCode: 'lower-bid' };
    if (b.bid < a.bid) return { winnerSeat: 'B', reasonCode: 'lower-bid' };
    return { winnerSeat: DUEL_RULES.seatPriority, reasonCode: 'tie-seat-priority' };
  }
  if (a.valid) return { winnerSeat: 'A', reasonCode: 'only-valid-bid' };
  if (b.valid) return { winnerSeat: 'B', reasonCode: 'only-valid-bid' };
  return { winnerSeat: null, reasonCode: 'no-valid-bid' };
}

function playLeg({ leg, orders, seatABot, seatBBot, seed }) {
  const seats = {
    A: { bot: seatABot, capacityLeft: DUEL_RULES.capacityPerLeg, score: 0, rng: makeRng(`botarena-bot:${seed}:${leg}:A:${seatABot.name}`) },
    B: { bot: seatBBot, capacityLeft: DUEL_RULES.capacityPerLeg, score: 0, rng: makeRng(`botarena-bot:${seed}:${leg}:B:${seatBBot.name}`) },
  };
  const records = [];
  for (const order of orders) {
    const results = {};
    for (const seat of ['A', 'B']) {
      const side = seats[seat];
      // Visible state only: the order, own capacity, own score, orders left. No opponent secrets.
      const visibleState = Object.freeze({
        leg,
        seat,
        orderIndex: order.index,
        ordersLeft: DUEL_RULES.ordersPerLeg - order.index + 1,
        size: order.size,
        ceiling: order.ceiling,
        cost: order.cost,
        costPerUnit: DUEL_RULES.costPerUnit,
        capacityLeft: side.capacityLeft,
        score: side.score,
        rng: side.rng,
      });
      results[seat] = askBot(side.bot, visibleState);
    }
    const decision = decideOrder(order, { result: results.A }, { result: results.B });
    let profit = 0;
    if (decision.winnerSeat) {
      const winner = seats[decision.winnerSeat];
      profit = results[decision.winnerSeat].bid - order.cost;
      winner.capacityLeft -= order.size;
      winner.score += profit;
    }
    records.push({
      leg,
      index: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost: order.cost,
      seatA: { bot: seatABot.name, bid: results.A.bid, valid: results.A.valid, note: results.A.reason },
      seatB: { bot: seatBBot.name, bid: results.B.bid, valid: results.B.valid, note: results.B.reason },
      winnerSeat: decision.winnerSeat,
      winnerBot: decision.winnerSeat ? seats[decision.winnerSeat].bot.name : null,
      profit,
      reasonCode: decision.reasonCode,
      capacityAfter: { A: seats.A.capacityLeft, B: seats.B.capacityLeft },
      scoreAfter: { A: seats.A.score, B: seats.B.score },
    });
  }
  return {
    records,
    summary: {
      leg,
      seatA: seatABot.name,
      seatB: seatBBot.name,
      scoreA: seats.A.score,
      scoreB: seats.B.score,
      capacityLeftA: seats.A.capacityLeft,
      capacityLeftB: seats.B.capacityLeft,
      ordersWonA: records.filter((r) => r.winnerSeat === 'A').length,
      ordersWonB: records.filter((r) => r.winnerSeat === 'B').length,
      ordersUnfilled: records.filter((r) => r.winnerSeat === null).length,
    },
  };
}

export function createDuelLog(botXInput, botYInput, seed) {
  // Mirror match (same bot both sides): label the copies so totals/winner stay unambiguous.
  const mirror = botXInput.name === botYInput.name;
  const botX = mirror ? { ...botXInput, name: `${botXInput.name} (1)` } : botXInput;
  const botY = mirror ? { ...botYInput, name: `${botYInput.name} (2)` } : botYInput;
  const cleanSeed = String(seed ?? '42').trim() || '42';
  const orders = generateOrders(cleanSeed);
  // Leg 1: botX in Seat A. Leg 2: same 30 orders, seats swapped, capacity reset to 24 each.
  const leg1 = playLeg({ leg: 1, orders, seatABot: botX, seatBBot: botY, seed: cleanSeed });
  const leg2 = playLeg({ leg: 2, orders, seatABot: botY, seatBBot: botX, seed: cleanSeed });
  const totalX = leg1.summary.scoreA + leg2.summary.scoreB;
  const totalY = leg1.summary.scoreB + leg2.summary.scoreA;
  const log = {
    format: 'botarena-duel/v1',
    seed: cleanSeed,
    bots: [botX.name, botY.name],
    seatPriority: DUEL_RULES.seatPriorityLabel,
    rules: { ...DUEL_RULES },
    orders,
    legs: [leg1.summary, leg2.summary],
    records: [...leg1.records, ...leg2.records],
    totals: { [botX.name]: totalX, [botY.name]: totalY },
    winner: totalX === totalY ? null : (totalX > totalY ? botX.name : botY.name),
    result: totalX === totalY ? 'draw' : `${totalX > totalY ? botX.name : botY.name} wins ${Math.max(totalX, totalY)}-${Math.min(totalX, totalY)}`,
  };
  log.hash = hashDuelLog(log);
  return log;
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).filter((k) => k !== 'hash').sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function hashDuelLog(log) {
  const text = canonical(log);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return ((h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')).slice(0, 10);
}

function bidText(side) {
  if (side.bid === null) return `${side.bot} passed`;
  return `${side.bot} bid ${side.bid}${side.valid ? '' : ` (invalid: ${side.note})`}`;
}

export function explainOrder(record) {
  const head = `Leg ${record.leg} order ${record.index}: size ${record.size}, ceiling ${record.ceiling}, cost ${record.cost}. `
    + `${bidText(record.seatA)}; ${bidText(record.seatB)}.`;
  if (record.reasonCode === 'lower-bid') {
    const loser = record.winnerSeat === 'A' ? record.seatB : record.seatA;
    return `${head} ${record.winnerBot} wins with the lower valid bid (${record.winnerSeat === 'A' ? record.seatA.bid : record.seatB.bid} < ${loser.bid}), `
      + `spends ${record.size} capacity and earns +${record.profit}.`;
  }
  if (record.reasonCode === 'tie-seat-priority') {
    return `${head} Equal valid bids at ${record.seatA.bid}: fixed seat priority gives the order to Seat A (left), `
      + `so ${record.winnerBot} spends ${record.size} capacity and earns +${record.profit}.`;
  }
  if (record.reasonCode === 'only-valid-bid') {
    return `${head} Only ${record.winnerBot} placed a valid bid, so it takes the order, `
      + `spends ${record.size} capacity and earns +${record.profit}.`;
  }
  return `${head} No valid bid (pass, bid at/below cost, above ceiling, or capacity too small), so the order goes to nobody.`;
}

export function exportDuelLogJson(log) {
  return JSON.stringify({ ...log, hash: hashDuelLog(log) }, null, 2);
}

export function importDuelLogJson(text) {
  const parsed = JSON.parse(text);
  if (!parsed || parsed.format !== 'botarena-duel/v1' || !Array.isArray(parsed.records)) {
    throw new Error('Not a botarena-duel/v1 log.');
  }
  const recomputed = hashDuelLog(parsed);
  if (parsed.hash !== recomputed) {
    throw new Error(`Hash mismatch: log says ${parsed.hash ?? '(none)'}, recomputed ${recomputed}. Import rejected.`);
  }
  if (parsed.records.length !== DUEL_RULES.ordersPerLeg * DUEL_RULES.legs) {
    throw new Error(`Expected 60 order records, found ${parsed.records.length}.`);
  }
  return { log: parsed, verified: true, hash: recomputed };
}

export function runRoundRobin(bots, seed) {
  const table = new Map(bots.map((bot) => [bot.name, {
    bot: bot.name, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreFor: 0, scoreAgainst: 0,
  }]));
  const fixtures = [];
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      // Both seat orders: X-vs-Y on the seed, Y-vs-X on seed+1000 (a same-seed swap would mirror exactly).
      for (const [x, y, fixtureSeed] of [[bots[i], bots[j], seed], [bots[j], bots[i], `${seed}+1000`]]) {
        const log = createDuelLog(x, y, fixtureSeed);
        const sx = log.totals[x.name];
        const sy = log.totals[y.name];
        fixtures.push({ x: x.name, y: y.name, seed: fixtureSeed, scoreX: sx, scoreY: sy, winner: log.winner, hash: log.hash });
        const tx = table.get(x.name);
        const ty = table.get(y.name);
        tx.played++; ty.played++;
        tx.scoreFor += sx; tx.scoreAgainst += sy;
        ty.scoreFor += sy; ty.scoreAgainst += sx;
        if (sx === sy) { tx.draws++; ty.draws++; tx.points += 1; ty.points += 1; }
        else if (sx > sy) { tx.wins++; ty.losses++; tx.points += 3; }
        else { ty.wins++; tx.losses++; ty.points += 3; }
      }
    }
  }
  const rows = [...table.values()]
    .map((row) => ({ ...row, averageScore: row.played ? row.scoreFor / row.played : 0 }))
    .sort((a, b) => b.points - a.points || b.averageScore - a.averageScore || a.bot.localeCompare(b.bot));
  return { rows, fixtures };
}

export function compareBotVersions(botX, botY, opponents, seeds) {
  const perOpponent = [];
  const changedOrders = [];
  let totalX = 0;
  let totalY = 0;
  for (const opponent of opponents) {
    let scoreX = 0;
    let scoreY = 0;
    let oppVsX = 0;
    let oppVsY = 0;
    for (const seed of seeds) {
      const logX = createDuelLog(botX, opponent, seed);
      const logY = createDuelLog(botY, opponent, seed);
      scoreX += logX.totals[botX.name];
      scoreY += logY.totals[botY.name];
      oppVsX += logX.totals[opponent.name];
      oppVsY += logY.totals[opponent.name];
      for (let k = 0; k < logX.records.length; k++) {
        const rx = logX.records[k];
        const ry = logY.records[k];
        const outcome = (record, candidate) => (record.winnerBot === candidate ? 'candidate' : record.winnerBot === null ? 'nobody' : 'opponent');
        const ox = outcome(rx, botX.name);
        const oy = outcome(ry, botY.name);
        const profitX = ox === 'candidate' ? rx.profit : 0;
        const profitY = oy === 'candidate' ? ry.profit : 0;
        if (ox !== oy) {
          changedOrders.push({
            opponent: opponent.name, seed, leg: rx.leg, index: rx.index,
            size: rx.size, ceiling: rx.ceiling,
            xOutcome: ox, yOutcome: oy, xProfit: profitX, yProfit: profitY,
            xBid: rx.seatA.bot === botX.name ? rx.seatA.bid : rx.seatB.bid,
            yBid: ry.seatA.bot === botY.name ? ry.seatA.bid : ry.seatB.bid,
          });
        }
      }
    }
    totalX += scoreX;
    totalY += scoreY;
    perOpponent.push({ opponent: opponent.name, scoreX, scoreY, oppVsX, oppVsY, difference: scoreY - scoreX });
  }
  return { botX: botX.name, botY: botY.name, seeds, perOpponent, changedOrders, totalX, totalY, difference: totalY - totalX };
}
