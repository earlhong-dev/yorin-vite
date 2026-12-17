// Guest RSVP Yes/No prompt dialog and host responses viewer dialog.

import { LIMITS, validateRsvp } from '../lib/validate.js';
import { button, h, icon, openModal, setBusy } from './dom.js';

function formatResponseTime(ms) {
  if (!ms) return '';
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return '';
  }
}

/**
 * Public Yes/No RSVP modal for guests viewing a shared invitation.
 * Includes a name input above Yes / No so the same share link can be used by any number of guests.
 */
export function openRsvpDialog({ invitationName, onSubmit, onClose } = {}) {
  void invitationName;
  let modal = null;
  const headingId = `rsvp-heading-${Math.random().toString(36).slice(2, 8)}`;

  function buildForm() {
    let submitting = false;
    let selected = '';

    const nameInput = h('input', {
      class: 'input',
      id: 'rsvp-guest-name',
      type: 'text',
      maxlength: LIMITS.guestName,
      placeholder: 'Enter your name',
      autocomplete: 'name',
      autofocus: true,
      required: true,
    });
    const nameError = h('p', { class: 'field-error', role: 'alert' });
    const choiceError = h('p', { class: 'field-error', role: 'alert' });
    const commentInput = h('textarea', {
      class: 'input rsvp-comment',
      id: 'rsvp-comment',
      rows: 2,
      maxlength: LIMITS.rsvpComment,
      placeholder: 'Leave a note or reason if you can’t make it (optional)',
    });
    const commentError = h('p', { class: 'field-error', role: 'alert' });
    const submitError = h('p', { class: 'field-error', role: 'alert' });

    nameInput.addEventListener('input', () => {
      nameError.textContent = '';
      submitError.textContent = '';
      nameInput.classList.remove('invalid');
    });

    commentInput.addEventListener('input', () => {
      commentError.textContent = '';
      submitError.textContent = '';
      commentInput.classList.remove('invalid');
    });

    const options = [
      { value: 'yes', text: 'Yes, we’d love to celebrate with you!' },
      { value: 'no', text: 'Sadly, we won’t be able to join you, but we’ll be celebrating with you in spirit.' },
    ];

    const optionBtns = options.map((opt) => {
      const btn = h(
        'button',
        {
          type: 'button',
          class: 'rsvp-option',
          role: 'radio',
          'aria-checked': 'false',
          dataset: { value: opt.value },
        },
        h('span', { class: 'rsvp-option-check', 'aria-hidden': 'true' }, icon('check', 14)),
        h('span', { class: 'rsvp-option-text' }, opt.text),
      );
      btn.addEventListener('click', () => {
        if (submitting) return;
        selected = opt.value;
        choiceError.textContent = '';
        submitError.textContent = '';
        optionBtns.forEach((b) => {
          const active = b.dataset.value === selected;
          b.classList.toggle('is-selected', active);
          b.setAttribute('aria-checked', String(active));
        });
      });
      return btn;
    });

    const submitBtn = button({
      label: 'Submit',
      type: 'submit',
      variant: 'primary',
      className: 'rsvp-submit-btn',
    });

    const form = h(
      'form',
      {
        class: 'stack rsvp-form',
        novalidate: true,
        onsubmit: async (e) => {
          e.preventDefault();
          if (submitting) return;
          submitError.textContent = '';

          const check = validateRsvp({
            guestName: nameInput.value,
            response: selected,
            comment: commentInput.value,
          });
          nameError.textContent = check.errors.guestName || '';
          choiceError.textContent = check.errors.response || '';
          commentError.textContent = check.errors.comment || '';
          nameInput.classList.toggle('invalid', Boolean(check.errors.guestName));
          commentInput.classList.toggle('invalid', Boolean(check.errors.comment));

          if (!check.valid) {
            if (check.errors.guestName) nameInput.focus();
            else if (check.errors.response) optionBtns[0].focus();
            else if (check.errors.comment) commentInput.focus();
            return;
          }

          submitting = true;
          nameInput.disabled = true;
          commentInput.disabled = true;
          optionBtns.forEach((b) => (b.disabled = true));
          setBusy(submitBtn, true, 'Submitting…');

          try {
            await onSubmit?.(check.value);
            modal.setContent(buildSuccess(check.value));
          } catch (error) {
            console.error(error);
            submitting = false;
            nameInput.disabled = false;
            commentInput.disabled = false;
            optionBtns.forEach((b) => (b.disabled = false));
            setBusy(submitBtn, false);
            submitError.textContent = error?.message || 'Couldn’t send your response. Please try again.';
          }
        },
      },
      h('h2', { id: headingId, class: 'display-md rsvp-heading' }, 'Will you attend?'),
      h(
        'label',
        { class: 'field' },
        h('span', { class: 'label' }, 'Your name'),
        nameInput,
        nameError,
      ),
      h(
        'div',
        { class: 'field' },
        h('div', { class: 'rsvp-options', role: 'radiogroup', 'aria-labelledby': headingId }, ...optionBtns),
        choiceError,
      ),
      h(
        'label',
        { class: 'field' },
        h('span', { class: 'label' }, 'Comment ', h('span', { class: 'muted rsvp-optional' }, '(optional)')),
        commentInput,
        commentError,
      ),
      submitBtn,
      submitError,
    );

    requestAnimationFrame(() => nameInput.focus());
    return form;
  }

  function buildSuccess({ guestName }) {
    return h(
      'div',
      { class: 'rsvp-done' },
      h('div', { class: 'rsvp-done-icon is-yes' }, icon('check', 24)),
      h('h3', { class: 'rsvp-done-title' }, 'Response sent!'),
      h(
        'p',
        { class: 'muted rsvp-done-text' },
        'Thank you, ',
        h('strong', {}, guestName),
        '. Your response has been recorded.',
      ),
      h(
        'div',
        { class: 'modal-actions rsvp-done-actions' },
        button({
          label: 'Respond again',
          variant: 'ghost',
          onClick: () => modal.setContent(buildForm()),
        }),
        button({
          label: 'Done',
          variant: 'primary',
          onClick: () => modal.close(),
        }),
      ),
    );
  }

  modal = openModal({
    labelledBy: headingId,
    size: 'sm',
    content: buildForm(),
    onClose,
  });
  return modal;
}

/**
 * Reusable Responses panel element for standalone or embedded views.
 */
export function createRsvpResponsesPanel({ rsvps = [], onMarkRead } = {}) {
  const el = h('div', { class: 'rsvp-panel' });
  const stickyUnreadIds = new Set();

  function render(list = []) {
    const unreadIds = list.filter((r) => !r.read).map((r) => r.id);
    if (unreadIds.length) {
      unreadIds.forEach((id) => stickyUnreadIds.add(id));
      Promise.resolve(onMarkRead?.(unreadIds)).catch((err) => console.error(err));
    }

    const body = list.length
      ? h(
          'ul',
          { class: 'rsvp-list' },
          ...list.map((r) => {
            const time = formatResponseTime(r.createdAt);
            const isYes = r.response === 'yes';
            const isNew = stickyUnreadIds.has(r.id);
            return h(
              'li',
              { class: `rsvp-row${isNew ? ' is-new' : ''}` },
              h(
                'div',
                { class: 'rsvp-row-main' },
                h(
                  'div',
                  { class: 'rsvp-row-name-wrap' },
                  h('span', { class: 'rsvp-guest-name' }, r.guestName),
                  isNew ? h('span', { class: 'rsvp-new-tag' }, 'New') : null,
                ),
                r.comment ? h('p', { class: 'rsvp-row-comment' }, r.comment) : null,
                time ? h('span', { class: 'rsvp-row-time' }, time) : null,
              ),
              h('span', { class: `rsvp-pill ${isYes ? 'is-yes' : 'is-no'}` }, isYes ? 'Attending' : 'Not Attending'),
            );
          }),
        )
      : h('p', { class: 'muted small rsvp-empty' }, 'No responses yet.');

    el.replaceChildren(body);
  }

  render(rsvps);
  return { el, update: render };
}

/**
 * Host modal showing all submitted Yes/No responses for one invitation.
 */
export function openRsvpResponsesDialog({ invitation, rsvps = [], onMarkRead } = {}) {
  const panel = createRsvpResponsesPanel({ rsvps, onMarkRead });
  let modal = null;
  modal = openModal({
    title: `Responses — ${invitation?.name || 'Invitation'}`,
    size: 'md',
    content: h(
      'div',
      { class: 'stack' },
      panel.el,
      h('div', { class: 'modal-actions' }, button({ label: 'Close', variant: 'primary', onClick: () => modal.close() })),
    ),
  });
  return modal;
}
