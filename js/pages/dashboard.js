// Dashboard — "My Events". Shows only the signed-in user's events (queried by ownerId).

import { formatDate, isPastDate, firstName } from '../lib/format.js';
import { eventTypeLabel } from '../lib/validate.js';
import { describeDbError, listAllInvitations, listEvents, subscribeRsvps } from '../services/db.js';
import { maybeShowChangelog } from '../ui/changelog-dialog.js';
import { h, icon } from '../ui/dom.js';
import { appPage, emptyState, errorState } from '../ui/shell.js';

export function eventCard(event, { unreadCount = 0 } = {}) {
  const past = isPastDate(event.date);
  return h(
    'a',
    { class: 'card event-card', href: `#/events/${encodeURIComponent(event.id)}`, dataset: { eventId: event.id } },
    h(
      'div',
      { class: 'event-card-top' },
      h('span', { class: 'event-card-type' }, eventTypeLabel(event)),
      h(
        'div',
        { class: 'event-card-badges' },
        past ? h('span', { class: 'chip chip-muted' }, 'Past') : null,
        unreadCount > 0 ? h('span', { class: 'notif-tag-new event-card-new-tag', title: `${unreadCount} new response${unreadCount === 1 ? '' : 's'}` }, 'New') : null,
      ),
    ),
    h('h3', { class: 'event-card-name' }, event.name),
    h(
      'ul',
      { class: 'event-meta' },
      h('li', {}, icon('calendar', 16), h('span', {}, formatDate(event.date))),
      h('li', {}, icon('pin', 16), h('span', {}, event.location)),
    ),
    h('span', { class: 'event-card-open' }, 'Open event →'),
  );
}

function skeletons(n = 8) {
  return h('div', { class: 'grid' }, ...Array.from({ length: n }, () => h('div', { class: 'card skeleton', 'aria-hidden': 'true' })));
}

export default async function dashboard({ user }) {
  const list = h('div', { class: 'section-body' }, skeletons());
  let alive = true;
  let eventsCache = null;
  let eventByInvId = new Map();
  let allRsvps = [];
  let unsubscribeRsvps = null;
  let changelogModal = null;

  function paint() {
    if (!alive || !eventsCache) return;
    if (!eventsCache.length) {
      list.replaceChildren(
        emptyState({
          iconName: 'calendar',
          title: 'No event created yet',
        }),
      );
      return;
    }
    const unreadByEvent = new Map();
    for (const r of allRsvps) {
      if (r.read) continue;
      const evId = eventByInvId.get(r.invitationId);
      if (evId) unreadByEvent.set(evId, (unreadByEvent.get(evId) || 0) + 1);
    }
    list.replaceChildren(
      h('div', { class: 'grid' }, ...eventsCache.map((ev) => eventCard(ev, { unreadCount: unreadByEvent.get(ev.id) || 0 }))),
    );
  }

  function startRsvpSubscription() {
    unsubscribeRsvps?.();
    unsubscribeRsvps = subscribeRsvps(
      user.uid,
      (rsvps) => {
        if (!alive) return;
        allRsvps = rsvps;
        paint();
      },
      (err) => console.warn('RSVP subscription error', err),
    );
  }

  async function load() {
    list.replaceChildren(skeletons());
    try {
      const [events, invitations] = await Promise.all([listEvents(user.uid), listAllInvitations(user.uid)]);
      if (!alive) return;
      eventsCache = events;
      eventByInvId = new Map(invitations.map((i) => [i.id, i.eventId]));
      startRsvpSubscription();
      paint();
      changelogModal = maybeShowChangelog();
    } catch (error) {
      console.error(error);
      if (alive) list.replaceChildren(errorState(describeDbError(error), load));
    }
  }

  load();

  const el = appPage(
    user,
    h('section', { class: 'page-head' }, h('div', {}, h('p', { class: 'eyebrow' }, `Welcome, ${firstName(user.displayName)}`), h('h1', { class: 'display-md dashboard-title' }, 'My Events')), h('a', { class: 'btn btn-primary', href: '#/events/new' }, icon('plus'), h('span', { class: 'btn-label' }, 'Create Event'))),
    list,
  );
  return {
    el,
    title: 'My Events',
    destroy: () => {
      alive = false;
      changelogModal?.close?.();
      unsubscribeRsvps?.();
    },
  };
}
