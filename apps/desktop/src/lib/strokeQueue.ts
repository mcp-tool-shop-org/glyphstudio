type Point = [number, number];

/** At most one native request in flight. Keep every intervening dab in order. */
export function strokeQueue(send: (points: Point[]) => Promise<void>) {
  let pending: Point[] = [];
  let running: Promise<void> | undefined;
  async function drain() {
    try {
      while (pending.length) {
        const batch = pending;
        pending = [];
        await send(batch);
      }
    } finally {
      running = undefined;
    }
  }
  return {
    enqueue(points: Point[]) {
      if (!points.length) return running;
      for (const point of points) pending.push(point);
      running ??= drain();
      return running;
    },
    flush: () => running,
  };
}
