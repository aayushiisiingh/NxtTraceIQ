export function uniqueActivity(events) {
  return [...new Map(events.map((event) => [event.id, event])).values()];
}

export function resourceLink(base, type, id) {
  if (type === 'repository') return `${base}/repositories?repo=${id}`;
  if (type === 'context') return `${base}/context?run=${id}`;
  if (type === 'verification') return `${base}/verification/${id}`;
  if (type === 'contract') return `${base}/verification?contract=${id}`;
  return base;
}
