'use strict';
// The status-filter registry: one entry per view that has status pills (the Map, the Gantt, the
// Calendar, the Graph, the Time view; the Board has none). An entry holds the view's pill titles, so the wording has
// one copy and the Statuses section reads one seam. The set itself is one for every view
// (loadStatusFilter in app.js). Same dual-environment export pattern as prefs.js.

const STATUS_FILTERS = {
  map: {
    title: (col, label, on) => `${on ? 'Hide' : 'Show'} ${label} cards on the map`,
  },
  gantt: {
    title: (col, label, on) => col === 'archive'
      ? `${on ? 'Hide' : 'Show'} archived cards on the timeline (dated archived cards render in their own Archive group, muted grey)`
      : `${on ? 'Hide' : 'Show'} ${label} cards on the timeline (the visible window re-derives from what's left)`,
  },
  calendar: {
    title: (col, label, on) => col === 'archive'
      ? `${on ? 'Hide' : 'Show'} archived cards on the calendar (dated archived cards render read-only, with the archived ball)`
      : `${on ? 'Hide' : 'Show'} ${label} cards on the calendar`,
  },
  graph: {
    title: (col, label, on) => col === 'archive'
      ? `${on ? 'Hide' : 'Show'} archived cards on the graph`
      : `${on ? 'Hide' : 'Show'} ${label} cards on the graph`,
  },
  time: {
    title: (col, label, on) => col === 'archive'
      ? `${on ? 'Hide' : 'Show'} the hours of archived cards in the Time view`
      : `${on ? 'Hide' : 'Show'} the hours of ${label} cards in the Time view`,
  },
};

function statusFilterTitle(view, col, label, on) {
  return STATUS_FILTERS[view].title(col, label, on);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { STATUS_FILTERS, statusFilterTitle };
}
