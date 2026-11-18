// Compatibility at the storage/UI boundary. Actual appointment and manual times
// remain constraints; the obsolete all-or-nothing lock does not remain an action.
export function withoutLocks(trip) {
  const next = structuredClone(trip);
  for (const a of next.activities) {
    if (a.arrangement) {
      if (a.planned_start === a.fixed) delete a.planned_start;
    } else if (a.locked && a.fixed !== undefined && a.planned_start === undefined) {
      a.planned_start = a.fixed;
    }
    if (a.locked) a.locked = false;
    if (!a.arrangement) delete a.fixed;
  }
  return next;
}
export const timeAnchor = a => !!(a.done || a.arrangement || a.planned_start !== undefined || a.locked);
export const canChangeStay = a => !!a && !a.done && a.arrangement?.kind !== 'station_departure';
