// Who gets which half hour. Pure functions: no database, no clock.
//
// Each buff has its own 48 slots a day and each player gets at most one buff a day, so every buff is a separate
// matching problem: players on one side, the half hours they can make on the other. Placing players one at a time along
// augmenting paths gives the most players a slot, and never takes a slot away from someone already placed (they may
// move to another time they ticked). So whoever is placed first always keeps a place, which is how the King's choices win.

export const SLOTS = 48;

const canMake = (slots, firstOpen) => {
  const out = [];
  for (let s = firstOpen; s < SLOTS; s++) if (slots[s] === '1') out.push(s);
  return out;
};

// requests:  [{ id, buff, slots, priority, at, prev }] players who answered and want a buff (prev: slot they had, if any)
// leftovers: [{ id, prev }] players who never answered; they fill what's still free on the default buff
// fixed:     [{ id, buff, slot }] pinned, already appointed or already past; never moved
export function buildSchedule({ requests, leftovers = [], fixed = [], firstOpen = 0, defaultBuff = null }) {
  const settled = new Set(fixed.map((f) => f.id));
  const lanes = new Map();
  const lane = (buff) => {
    if (!lanes.has(buff)) lanes.set(buff, { blocked: new Set(fixed.filter((f) => f.buff === buff).map((f) => f.slot)), owner: new Map() });
    return lanes.get(buff);
  };
  const assignments = [];
  const unplaced = [];

  const order = requests.filter((r) => !settled.has(r.id))
    .sort((a, b) => (b.priority || 0) - (a.priority || 0) || a.at - b.at || a.id - b.id);
  for (const r of order) {
    const { blocked, owner } = lane(r.buff);
    if (!place(r, blocked, owner, new Set(), firstOpen)) unplaced.push(r.id);
  }
  for (const [buff, { owner }] of lanes) for (const [slot, r] of owner) assignments.push({ id: r.id, buff, slot, source: 'chosen' });

  const leftOut = [];
  if (defaultBuff) {
    const { blocked, owner } = lane(defaultBuff);
    const used = new Set([...blocked, ...owner.keys()]);
    const waiting = leftovers.filter((p) => !settled.has(p.id));
    const give = (p, slot) => { used.add(slot); assignments.push({ id: p.id, buff: defaultBuff, slot, source: 'leftover' }); };
    const rest = [];
    for (const p of waiting) (p.prev != null && p.prev >= firstOpen && !used.has(p.prev)) ? give(p, p.prev) : rest.push(p);
    let s = firstOpen;
    for (const p of rest) {
      while (s < SLOTS && used.has(s)) s++;
      if (s >= SLOTS) leftOut.push(p.id); else give(p, s);
    }
  } else leftOut.push(...leftovers.filter((p) => !settled.has(p.id)).map((p) => p.id));

  return { assignments, unplaced, leftOut };
}

function place(r, blocked, owner, seen, firstOpen) {
  const options = canMake(r.slots, firstOpen).filter((s) => !blocked.has(s));
  if (r.prev != null && options.includes(r.prev)) options.sort((a, b) => (b === r.prev) - (a === r.prev) || a - b);
  for (const s of options) if (!owner.has(s) && !seen.has(s)) { owner.set(s, r); return true; }
  for (const s of options) {
    if (seen.has(s)) continue;
    seen.add(s);
    if (place(owner.get(s), blocked, owner, seen, firstOpen)) { owner.set(s, r); return true; }
  }
  return false;
}

// The conflicts only the King can settle. For each player without a slot, follow "who holds a time they could make, and
// what else could that person make" until nothing new turns up. That set of players is competing for that set of slots,
// with fewer slots than players, and no reshuffling can fix it.
//
// requests as above; assigned: [{ id, buff, slot, source, fixed }] the schedule as it stands.
export function findConflicts({ requests, assigned, firstOpen = 0 }) {
  const byId = new Map(requests.map((r) => [r.id, r]));
  const has = new Set(assigned.map((a) => a.id));
  const holder = new Map(assigned.map((a) => [`${a.buff}:${a.slot}`, a]));
  const groups = [];
  for (const r of requests) {
    if (has.has(r.id)) continue;
    const players = new Set([r.id]), slots = new Set();
    let fits = false;
    const queue = [r];
    while (queue.length) {
      const p = queue.shift();
      for (const s of canMake(p.slots, firstOpen)) {
        if (slots.has(s)) continue;
        const a = holder.get(`${r.buff}:${s}`);
        if (a && a.fixed) continue;
        slots.add(s);
        if (!a || a.source === 'leftover' || !byId.has(a.id)) { fits = true; continue; }
        if (!players.has(a.id)) { players.add(a.id); queue.push(byId.get(a.id)); }
      }
    }
    // players without a slot who compete for any of the same times belong to one conflict
    const mine = { buff: r.buff, players, slots, fits };
    for (let i = groups.length - 1; i >= 0; i--) {
      const g = groups[i];
      if (g.buff !== r.buff || ![...slots].some((s) => g.slots.has(s))) continue;
      g.players.forEach((p) => players.add(p));
      g.slots.forEach((s) => slots.add(s));
      mine.fits = mine.fits || g.fits;
      groups.splice(i, 1);
    }
    groups.push(mine);
  }
  return groups.map((g) => ({
    buff: g.buff,
    slots: [...g.slots].sort((a, b) => a - b),
    players: [...g.players],
    fits: g.fits,                                                        // true: Redo would find room
    decided: !g.fits && [...g.players].every((id) => !has.has(id) || byId.get(id).priority),
  }));
}
