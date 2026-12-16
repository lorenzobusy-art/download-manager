export function createWatcher(initialList) {
  const map = new Map();

  const effective = (item) => {
    if (item.status === 'complete' && item.fetchingInfo === true) {
      return 'active';
    }
    return item.status;
  };

  for (const item of initialList) {
    if (item.pending || item.status === 'queued') continue;
    const status = effective(item);
    map.set(item.id, status);
  }

  return function check(list) {
    const events = [];
    const seenIds = new Set();

    for (const item of list) {
      if (item.pending) continue;
      const id = item.id;
      seenIds.add(id);
      const curStatus = effective(item);
      const prevStatus = map.get(id);

      // Chi aspetta in coda non è ancora "avviato": lo si annuncia quando parte.
      if (!prevStatus && curStatus === 'queued') continue;
      if (!prevStatus && curStatus !== 'paused') {
        events.push({ type: 'started', item });
        if (curStatus === 'complete') {
          events.push({ type: 'finished', item });
        } else if (curStatus === 'error') {
          events.push({ type: 'failed', item });
        }
      } else if (prevStatus !== curStatus) {
        if (curStatus === 'complete') {
          events.push({ type: 'finished', item });
        } else if (curStatus === 'error') {
          events.push({ type: 'failed', item });
        }
      }
      map.set(id, curStatus);
    }

    for (const id of map.keys()) {
      if (!seenIds.has(id)) {
        map.delete(id);
      }
    }

    return events;
  };
}
