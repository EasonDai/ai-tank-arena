export const FRAG_FUSE = 86;
export const FRAG_ARM_FRAMES = 8;
export const FRAGMENT_LIFE = 30;
export const LASER_RANGE = 106;
export const GATLING_SPIN_FRAMES = 12;

export const powerupTypes = {
  laser: { label: "激光", mark: "激", color: "#83e7ff", ammo: 1 },
  gatling: { label: "加特林", mark: "速", color: "#ffd071", ammo: 4 },
  frag: { label: "破片弹", mark: "破", color: "#ff9a84", ammo: 1 },
};

export function createPowerups(seed, centers, tankCount) {
  let randomState = (seed ^ 0xdeb93c4d) >>> 0;
  const kinds = Object.keys(powerupTypes);
  const inventory = Array(tankCount).fill(null);
  let crates = [];
  let serial = 0;
  let nextDrop = delay(4, 8);

  function randomIndex(count) {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
    return Math.floor(randomState * count / 4294967296);
  }

  function delay(minSeconds, maxSeconds) {
    return minSeconds * 60 + randomIndex((maxSeconds - minSeconds) * 60 + 1);
  }

  function spawn(cars, frame) {
    const vacancies = centers.filter(point =>
      crates.every(crate => Math.hypot(crate.x - point.x, crate.y - point.y) > 110) &&
      cars.every(car => !car.alive || Math.hypot(car.x - point.x, car.y - point.y) > 70));
    if (!vacancies.length) {
      nextDrop = frame + 30;
      return;
    }
    const point = vacancies[randomIndex(vacancies.length)];
    const kind = kinds[randomIndex(kinds.length)];
    crates.push({ id: serial++, kind, ...point, expiresAt: null });
    nextDrop = frame + delay(6, 12);
  }

  return {
    get crates() { return crates; },
    inventory,
    update(cars, frame, onPickup) {
      const wasFull = crates.length === 2;
      crates = crates.filter(crate => {
        const arrivals = cars.filter(car => car.alive && !inventory[car.seat] &&
          (car.x - crate.x) ** 2 + (car.y - crate.y) ** 2 <= 24 ** 2);
        if (!arrivals.length) return true;
        arrivals.sort((a, b) => Math.hypot(a.x - crate.x, a.y - crate.y) -
          Math.hypot(b.x - crate.x, b.y - crate.y) || a.x - b.x || a.y - b.y);
        const owner=arrivals[0].seat;
        inventory[owner] = { kind: crate.kind, ammo: powerupTypes[crate.kind].ammo };
        onPickup?.(owner,crate);
        return false;
      });
      if (wasFull && crates.length < 2) nextDrop = frame + delay(6, 12);
      if (crates.length < 2 && frame >= nextDrop) spawn(cars, frame);
    },
    consume(seat) {
      const item = inventory[seat];
      inventory[seat] = item.ammo > 1 ? { kind: item.kind, ammo: item.ammo - 1 } : null;
    },
  };
}
