// Saved-invitation card and the full-size preview dialog.

import { fetchFileBlob } from '../services/storage.js';
import { button, h, icon, openModal } from './dom.js';
import { createMultiFileViewer } from './file-viewer.js';
import { renderInvitation } from './render-invitation.js';
import { createRsvpResponsesPanel } from './rsvp-dialog.js';
import { createSharePanel } from './share-dialog.js';

function thumbnail(inv) {
  if (inv.creationType === 'created') {
    return h('div', { class: 'thumb thumb-created' }, renderInvitation(inv.design, { label: `Preview of ${inv.name}` }));
  }
  const files = inv.files?.length ? inv.files : inv.file ? [inv.file] : [];
  const first = files[0];
  const moreBadge = files.length > 1 ? h('span', { class: 'thumb-more', title: `${files.length} files` }, `+${files.length - 1}`) : null;
  if (inv.thumbnail) {
    return h('div', { class: 'thumb thumb-upload' }, h('img', { src: inv.thumbnail, alt: `Preview of ${inv.name}`, loading: 'lazy' }), moreBadge);
  }
  const isPdf = first?.kind === 'pdf';
  return h('div', { class: 'thumb thumb-upload thumb-placeholder' }, icon(isPdf ? 'file' : 'image', 40), h('span', {}, isPdf ? 'PDF' : 'Image'), moreBadge);
}

function rsvpStats(rsvps = []) {
  const totalCount = rsvps.length;
  const unreadCount = rsvps.filter((r) => !r.read).length;
  const yesCount = rsvps.filter((r) => r.response === 'yes').length;
  const noCount = rsvps.filter((r) => r.response === 'no').length;
  return { totalCount, unreadCount, yesCount, noCount };
}

function rsvpNotifButton(inv, rsvps, onViewRsvps) {
  const { totalCount, unreadCount } = rsvpStats(rsvps);
  if (!totalCount) return null;
  const label = unreadCount > 0
    ? `${unreadCount} new response${unreadCount === 1 ? '' : 's'}`
    : `${totalCount} response${totalCount === 1 ? '' : 's'}`;
  return h(
    'button',
    {
      type: 'button',
      class: `inv-rsvp-notif${unreadCount > 0 ? ' is-unread' : ''}`,
      onclick: () => onViewRsvps?.(inv),
    },
    icon('bell', 14),
    h('span', {}, label),
    unreadCount > 0 ? h('span', { class: 'inv-notif-dot', 'aria-hidden': 'true' }) : null,
  );
}

function statusInfo(inv) {
  if (inv.sharingEnabled === true && inv.shareToken) return { label: 'Sent', cls: 'is-shared' };
  if (inv.shareToken) return { label: 'Link off', cls: 'is-off' };
  return { label: 'Not shared', cls: 'is-private' };
}

let activeMenuClose = null;
let menuListenersBound = false;

function ensureMenuGlobalListeners() {
  if (menuListenersBound) return;
  menuListenersBound = true;
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.inv-menu-wrap')) activeMenuClose?.();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') activeMenuClose?.();
  });
}

export function invitationCard(inv, categoryName, { onShare, onEdit, onDelete, onPreview, rsvps = [], onViewRsvps }) {
  void categoryName;
  const open = h('button', { class: 'thumb-button', type: 'button', 'aria-label': `Preview ${inv.name}`, onclick: () => onPreview(inv) }, thumbnail(inv));
  const { unreadCount } = rsvpStats(rsvps);

  const thumbBadge = unreadCount > 0
    ? h(
      'button',
      {
        type: 'button',
        class: 'thumb-notif-btn',
        'aria-label': `${unreadCount} new response${unreadCount === 1 ? '' : 's'} for ${inv.name}. Click to view.`,
        title: 'View new responses',
        onclick: () => onViewRsvps?.(inv),
      },
      icon('bell', 13),
      h('span', {}, String(unreadCount)),
    )
    : null;

  const notifBtn = rsvpNotifButton(inv, rsvps, onViewRsvps);

  return h(
    'article',
    { class: 'card inv-card', dataset: { invitationId: inv.id } },
    h('div', { class: 'thumb-wrap' }, open, thumbBadge),
    h(
      'div',
      { class: 'inv-card-body' },
      h('h4', { class: 'inv-card-name', title: inv.name }, inv.name),
      notifBtn,
      h(
        'div',
        { class: 'card-actions' },
        button({ icon: 'edit', variant: 'ghost', size: 'sm', onClick: () => onEdit(inv), ariaLabel: `Edit ${inv.name}`, title: 'Edit invitation' }),
        button({ icon: 'trash', variant: 'ghost-danger', size: 'sm', onClick: () => onDelete(inv), ariaLabel: `Delete ${inv.name}`, title: 'Delete invitation' }),
        button({ icon: 'share', variant: 'ghost', size: 'sm', className: 'card-share-btn', onClick: () => onShare(inv), ariaLabel: `Share ${inv.name}`, title: 'Share invitation' }),
      ),
    ),
  );
}

export function invitationRow(inv, categoryName, { onShare, onEdit, onDelete, onPreview, rsvps = [], onViewRsvps }) {
  void onViewRsvps;
  ensureMenuGlobalListeners();
  const { totalCount, unreadCount } = rsvpStats(rsvps);
  const status = statusInfo(inv);

  const responseCellContent = totalCount > 0
    ? h(
      'span',
      {
        class: 'inv-list-resp-num',
        'aria-label': `${totalCount} response${totalCount === 1 ? '' : 's'}${unreadCount > 0 ? `, ${unreadCount} new` : ''}`,
      },
      String(totalCount),
    )
    : h('span', { class: 'inv-list-resp-zero', 'aria-label': '0 responses' }, '0');

  let open = false;
  const menuBtn = h(
    'button',
    {
      type: 'button',
      class: 'icon-btn inv-menu-btn',
      'aria-haspopup': 'menu',
      'aria-expanded': 'false',
      'aria-label': `More actions for ${inv.name}`,
      title: 'Actions',
    },
    icon('moreVertical', 18),
  );

  const closeMenu = () => {
    if (!open) return;
    open = false;
    menuEl.hidden = true;
    menuEl.classList.remove('is-up');
    menuBtn.setAttribute('aria-expanded', 'false');
    menuWrap.classList.remove('is-open');
    if (activeMenuClose === closeMenu) activeMenuClose = null;
  };

  const menuEl = h(
    'div',
    { class: 'inv-menu', role: 'menu', hidden: true },
    h(
      'button',
      {
        type: 'button',
        class: 'inv-menu-item',
        role: 'menuitem',
        onclick: (e) => {
          e.stopPropagation();
          closeMenu();
          onEdit(inv);
        },
      },
      icon('edit', 15),
      h('span', {}, 'Edit'),
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'inv-menu-item',
        role: 'menuitem',
        onclick: (e) => {
          e.stopPropagation();
          closeMenu();
          onShare(inv);
        },
      },
      icon('share', 15),
      h('span', {}, 'Share'),
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'inv-menu-item inv-menu-item-danger',
        role: 'menuitem',
        onclick: (e) => {
          e.stopPropagation();
          closeMenu();
          onDelete(inv);
        },
      },
      icon('trash', 15),
      h('span', {}, 'Delete'),
    ),
  );

  const menuWrap = h('div', { class: 'inv-menu-wrap' }, menuBtn, menuEl);

  menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (open) {
      closeMenu();
      return;
    }
    activeMenuClose?.();
    open = true;
    menuEl.classList.remove('is-up');
    menuEl.hidden = false;
    const btnRect = menuBtn.getBoundingClientRect();
    const menuRect = menuEl.getBoundingClientRect();
    const spaceBelow = window.innerHeight - btnRect.bottom - 12;
    const spaceAbove = btnRect.top - 12;
    if (menuRect.height + 4 > spaceBelow && spaceAbove > spaceBelow) {
      menuEl.classList.add('is-up');
    }
    menuBtn.setAttribute('aria-expanded', 'true');
    menuWrap.classList.add('is-open');
    activeMenuClose = closeMenu;
  });

  const row = h(
    'div',
    {
      class: 'inv-list-row',
      role: 'row',
      tabindex: '0',
      'aria-label': `Open ${inv.name}`,
      dataset: { invitationId: inv.id },
      onclick: (e) => {
        if (e.target.closest('.inv-menu-wrap')) return;
        onPreview(inv);
      },
      onkeydown: (e) => {
        if (e.target !== row) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onPreview(inv);
        }
      },
    },
    unreadCount > 0 ? h('span', { class: 'notif-tag-new inv-list-new-tag', title: `${unreadCount} new response${unreadCount === 1 ? '' : 's'}` }, 'New') : null,
    h(
      'div',
      { class: 'inv-list-cell inv-list-name-col', role: 'cell' },
      h('div', { class: 'inv-list-thumb' }, thumbnail(inv)),
      h(
        'div',
        { class: 'inv-list-name-wrap' },
        h('div', { class: 'inv-list-title', title: inv.name }, inv.name),
        categoryName ? h('span', { class: 'inv-list-meta muted small' }, categoryName) : null,
      ),
    ),
    h(
      'div',
      { class: 'inv-list-cell inv-list-response-col', role: 'cell', dataset: { label: 'Response' } },
      responseCellContent,
    ),
    h(
      'div',
      { class: 'inv-list-cell inv-list-status-col', role: 'cell', dataset: { label: 'Status' } },
      h('span', { class: `inv-status-pill ${status.cls}` }, status.label),
    ),
    h(
      'div',
      { class: 'inv-list-cell inv-list-edit-col', role: 'cell' },
      menuWrap,
    ),
  );

  return row;
}

export function invitationList(rows) {
  return h(
    'div',
    { class: 'card inv-list', role: 'table', 'aria-label': 'Invitations' },
    h(
      'div',
      { class: 'inv-list-head', role: 'row' },
      h('div', { class: 'inv-list-hcell', role: 'columnheader' }, 'Name'),
      h('div', { class: 'inv-list-hcell inv-list-hcell-center', role: 'columnheader' }, 'Response'),
      h('div', { class: 'inv-list-hcell inv-list-hcell-center', role: 'columnheader' }, 'Status'),
      h('div', { class: 'inv-list-hcell inv-list-hcell-edit', role: 'columnheader' }, 'Edit'),
    ),
    h('div', { class: 'inv-list-body', role: 'rowgroup' }, ...rows),
  );
}

/** Unified fixed-size preview window: large invitation preview on the left, Share + Responses stacked on the right. */
export function openInvitationPreview(inv, { onShareChange, rsvps = [], onMarkRead, onClose } = {}) {
  let viewer = null;
  const previewPane = h('div', { class: 'inv-workspace-preview' });
  const sharePanel = createSharePanel(inv, onShareChange, { autoEnable: true, compact: true });
  const responsesPanel = createRsvpResponsesPanel({ rsvps, onMarkRead });

  const shareBox = h(
    'section',
    { class: 'inv-workspace-pane inv-workspace-share' },
    h('h3', { class: 'inv-workspace-heading' }, icon('share', 15), h('span', {}, 'Share')),
    sharePanel.el,
  );

  const responsesBox = h(
    'section',
    { class: 'inv-workspace-pane inv-workspace-responses' },
    h('h3', { class: 'inv-workspace-heading' }, icon('bell', 15), h('span', {}, 'Responses')),
    responsesPanel.el,
  );

  const workspace = h(
    'div',
    { class: 'inv-workspace' },
    previewPane,
    h('aside', { class: 'inv-workspace-side' }, shareBox, responsesBox),
  );

  const modal = openModal({
    title: inv.name,
    size: 'workspace',
    content: workspace,
    onClose: () => {
      viewer?.destroy?.();
      onClose?.();
    },
  });

  if (inv.creationType === 'created') {
    previewPane.append(h('div', { class: 'preview-created' }, renderInvitation(inv.design)));
  } else {
    const files = inv.files?.length ? inv.files : inv.file ? [inv.file] : [];
    if (!files.length) {
      previewPane.append(h('p', { class: 'muted' }, 'No files attached.'));
    } else {
      previewPane.append(h('div', { class: 'pdf-status muted' }, 'Loading…'));
      Promise.all(
        files.map((f) =>
          fetchFileBlob(f.path, f.contentType).then((blob) => ({
            blob,
            kind: f.kind,
            name: f.name || inv.name,
            width: f.width,
            height: f.height,
          })),
        ),
      )
        .then(async (loaded) => {
          if (!previewPane.isConnected) return;
          viewer = createMultiFileViewer(loaded, { defaultLayout: inv.viewMode || 'vertical' });
          if (loaded.every((item) => item.kind !== 'pdf')) {
            await viewer.ready;
          }
          if (!previewPane.isConnected) return;
          previewPane.replaceChildren(viewer.el);
        })
        .catch((error) => {
          previewPane.replaceChildren(h('p', { class: 'field-error' }, error.message || 'Couldn’t load the file.'));
        });
    }
  }

  return {
    ...modal,
    invitationId: inv.id,
    updateRsvps: (nextRsvps) => responsesPanel.update(nextRsvps),
  };
}
