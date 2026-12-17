// Release changelog modal ("Yorin.vite Final Update is LIVE!") with persistent "Do not show again".

import { button, h, icon, openModal } from './dom.js';

export const APP_VERSION = '1.0.0';
const DISMISS_KEY = `yorin:changelog:dismissed:${APP_VERSION}`;
const SESSION_SHOWN_KEY = `yorin:changelog:shown:${APP_VERSION}`;

const CHANGELOG_ITEMS = [
  {
    iconName: 'sparkle',
    title: 'Envelope-First Invitation Reveal',
    text: 'Shared invitation links open with a sealed envelope and animated reveal before displaying your invitation.',
  },
  {
    iconName: 'check',
    title: 'Guest RSVP & Attendance Prompt',
    text: 'Guests can enter their name, choose Attending or Not Attending, and leave an optional comment via reusable share links.',
  },
  {
    iconName: 'bell',
    title: 'Live Response Notifications',
    text: 'Real-time "New" badges appear on My Events cards and invitation rows whenever new responses arrive.',
  },
  {
    iconName: 'eye',
    title: 'Unified Preview, Share & Responses Window',
    text: 'Click any invitation to view a fixed-size preview on the left with Share controls and live Responses stacked on the right.',
  },
  {
    iconName: 'list',
    title: 'Default List View & Quick Menu',
    text: 'Invitations now default to a clean Name · Response · Status · Edit list with a 3-dot action menu and Grid view toggle.',
  },
  {
    iconName: 'chevronRight',
    title: 'Upgraded Multi-Page Viewing',
    text: 'Page-by-page horizontal sliding, 3D page flip with unified dot pagination, and vertical scroll with a right-side page rail.',
  },
];

function readStorage(store, key) {
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(store, key, value) {
  try {
    if (value == null) store.removeItem(key);
    else store.setItem(key, value);
  } catch {
    // ignore storage quota / private mode restrictions
  }
}

export function isChangelogDismissed() {
  return readStorage(localStorage, DISMISS_KEY) === '1';
}

export function setChangelogDismissed(dismissed) {
  writeStorage(localStorage, DISMISS_KEY, dismissed ? '1' : null);
}

/**
 * Opens the v1.0.0 Official Release changelog modal.
 */
export function openChangelogDialog({ onClose } = {}) {
  let modal = null;
  const checkbox = h('input', {
    type: 'checkbox',
    class: 'changelog-checkbox',
    checked: isChangelogDismissed(),
  });

  checkbox.addEventListener('change', () => {
    setChangelogDismissed(checkbox.checked);
  });

  const header = h(
    'div',
    { class: 'changelog-hero' },
    h('span', { class: 'changelog-version' }, `${APP_VERSION} Official Release`),
    h('h2', { class: 'display-md changelog-title' }, 'Yorin.vite Final Update is LIVE!'),
  );

  const list = h(
    'ul',
    { class: 'changelog-list' },
    ...CHANGELOG_ITEMS.map((item) =>
      h(
        'li',
        { class: 'changelog-item' },
        h('span', { class: 'changelog-item-icon', 'aria-hidden': 'true' }, icon(item.iconName, 16)),
        h(
          'div',
          { class: 'changelog-item-body' },
          h('strong', { class: 'changelog-item-title' }, item.title),
          h('p', { class: 'muted small changelog-item-text' }, item.text),
        ),
      ),
    ),
  );

  const foot = h(
    'div',
    { class: 'changelog-foot' },
    h(
      'label',
      { class: 'changelog-dismiss' },
      checkbox,
      h('span', {}, 'Do not show again'),
    ),
    button({
      label: 'Got it',
      variant: 'primary',
      onClick: () => modal.close(),
    }),
  );

  modal = openModal({
    size: 'md',
    content: h('div', { class: 'changelog' }, header, list, foot),
    onClose: () => {
      if (checkbox.checked) setChangelogDismissed(true);
      onClose?.();
    },
  });

  return modal;
}

/**
 * Automatically shows the changelog once per session unless the user checked "Do not show again".
 */
export function maybeShowChangelog() {
  if (isChangelogDismissed()) return null;
  if (readStorage(sessionStorage, SESSION_SHOWN_KEY) === '1') return null;
  writeStorage(sessionStorage, SESSION_SHOWN_KEY, '1');
  return openChangelogDialog();
}
