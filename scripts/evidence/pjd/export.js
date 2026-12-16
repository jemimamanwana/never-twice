// mongosh script: export one restored PJD source as JSONL to stdout, keeping only the
// fields the evidence study needs (repeat detection via links/reopens, text for the matcher).
// Usage: mongosh --quiet JiraReposAnon --eval "globalThis.COLL='Apache'; load('/export.js'); undefined"
/* global db, print, COLL */
const name = (x) => (x && x.name) || null;
const out = [];
const flush = () => { if (out.length) { print(out.join('\n')); out.length = 0; } };

db.getCollection(COLL).find({}).batchSize(1000).forEach((d) => {
  const f = d.fields || {};
  const links = (f.issuelinks || []).map((l) => ({
    type: name(l.type),
    dir: l.outwardIssue ? 'out' : 'in',
    label: l.outwardIssue ? l.type && l.type.outward : l.type && l.type.inward,
    key: (l.outwardIssue || l.inwardIssue || {}).key || null,
  }));
  const statusChanges = [];
  const resolutionChanges = [];
  const linkEvents = [];
  for (const h of (d.changelog && d.changelog.histories) || []) {
    for (const it of h.items || []) {
      if (it.field === 'status') statusChanges.push({ at: h.created, from: it.fromString, to: it.toString });
      else if (it.field === 'resolution') resolutionChanges.push({ at: h.created, from: it.fromString, to: it.toString });
      else if (it.field === 'Link') linkEvents.push({ at: h.created, from: it.from, to: it.to, text: it.toString || it.fromString });
    }
  }
  const comments = f.comments || (f.comment && f.comment.comments) || [];
  out.push(JSON.stringify({
    source: COLL,
    id: d.id,
    key: d.key,
    project: f.project && f.project.key,
    type: name(f.issuetype),
    status: name(f.status),
    resolution: name(f.resolution),
    priority: name(f.priority),
    created: f.created || null,
    resolved: f.resolutiondate || null,
    updated: f.updated || null,
    summary: f.summary || '',
    description: typeof f.description === 'string' ? f.description : null,
    labels: f.labels || [],
    components: (f.components || []).map(name),
    links,
    commentCount: comments.length,
    commentTimes: comments.map((c) => c.created),
    statusChanges,
    resolutionChanges,
    linkEvents,
  }));
  if (out.length >= 1000) flush();
});
flush();
