import {esc} from './ui-controls.js';

export function discussionChoices(trip) {
  const choices = [{value:'trip', label:'整段旅行', scope:{type:'trip'}}];
  for (const {day, date} of trip.days) {
    choices.push({value:'day-'+day, label:'DAY '+day+' · '+date, scope:{type:'day',day}});
    const stops=trip.activities.filter(activity => activity.day === day);
    const names=stops.map(stop=>trip.place_refs[stop.place]?.name);
    for (const [index,stop] of stops.entries()) {
      const ref = trip.place_refs[stop.place];
      if (!ref) continue;
      const repeated=names.indexOf(ref.name)!==names.lastIndexOf(ref.name);
      choices.push({
        value:'activity-'+stop.id, label:ref.name+(repeated?' · 第 '+(index+1)+' 站':''), depth:stop.parent_activity_id ? 2 : 1,
        scope:{type:'place', day, activity_id:stop.id, name:ref.name, ...(ref.providerId ? {place_id:ref.providerId} : {})}
      });
    }
  }
  return choices;
}

// Older place threads had only a POI. Reuse one for a visit only when the
// itinerary identifies it uniquely. A stable stop ID also survives a day move.
export function resolveDiscussion(scope, choices) {
  if (scope.type !== 'place') return scope;
  const matches = choices.filter(({scope:visit}) => {
    if (visit.type !== 'place') return false;
    if (scope.place_id ? scope.place_id !== visit.place_id : scope.name !== visit.name) return false;
    if (scope.activity_id) return scope.activity_id === visit.activity_id;
    return !scope.day || scope.day === visit.day;
  });
  return matches.length === 1 ? matches[0].scope : scope;
}

export function sameDiscussion(a,b) {
  if (a.type !== b.type) return false;
  if (a.type === 'trip') return true;
  if (a.type === 'day') return a.day === b.day;
  return a.activity_id === b.activity_id && a.day === b.day && a.place_id === b.place_id &&
    (Boolean(a.place_id) || a.name === b.name);
}

export function discussionLabel(scope) {
  if (scope.type === 'trip') return '整段旅行';
  if (scope.type === 'day') return 'DAY '+scope.day;
  return (scope.day ? 'DAY '+scope.day+' · ' : '')+scope.name;
}

export function discussionOptions(scope, choices) {
  const current = resolveDiscussion(scope, choices);
  const selected = choices.find(choice => sameDiscussion(choice.scope,current));
  const rows = choices.map(({value,label,depth,scope:topic}) => {
    const branch = depth ? '<span class="scope-branch" aria-hidden="true">'+(depth === 2 ? '　　↳ ' : '　↳ ')+'</span>' : '';
    return '<option value="'+esc(value)+'" data-level="'+(depth || 0)+'"'+(selected?.value === value ? ' selected' : '')+
      (depth ? ' aria-label="'+esc('DAY '+topic.day+' · '+label)+'"' : '')+'>'+branch+'<span>'+esc(label)+'</span></option>';
  });
  if (!selected) rows.push('<option value="external" selected>'+esc(discussionLabel(current))+'</option>');
  rows.push('<option value="search">搜索其他地点…</option>');
  return '<button type="button"><selectedcontent></selectedcontent></button>'+rows.join('');
}
