// Animated envelope intro shown first on public shared invitations.
// Displays the invitation title above a centered sealed envelope; clicking/tapping
// plays the flap-opening & card-rise animation before transitioning to the invitation.

import { h } from './dom.js';

const OPEN_DURATION_MS = 1050;

/**
 * Creates the envelope-first intro screen.
 * @param {{ title: string, onOpen: () => void }} opts
 * @returns {{ el: HTMLElement, destroy: () => void }}
 */
export function createEnvelopeIntro({ title, onOpen }) {
  let opening = false;
  let timer = null;
  let destroyed = false;

  const btn = h(
    'button',
    {
      type: 'button',
      class: 'envelope-btn',
      'aria-label': `Open invitation: ${title || 'Invitation'}`,
    },
    h(
      'div',
      { class: 'envelope-scene', 'aria-hidden': 'true' },
      h(
        'div',
        { class: 'envelope' },
        h('div', { class: 'envelope-back' }),
        h(
          'div',
          { class: 'envelope-card' },
          h(
            'div',
            { class: 'envelope-card-inner' },
            h('span', { class: 'envelope-card-ornament' }, '✦'),
            h('span', { class: 'envelope-card-line is-wide' }),
            h('span', { class: 'envelope-card-line' }),
            h('span', { class: 'envelope-card-line is-short' }),
          ),
        ),
        h('div', { class: 'envelope-pocket' }),
        h('div', { class: 'envelope-flap' }),
        h('div', { class: 'envelope-seal' }, h('span', { class: 'envelope-seal-mark' }, 'Y')),
      ),
    ),
  );

  const hint = h('p', { class: 'envelope-hint muted small' }, 'Tap to open your invitation');

  const root = h(
    'div',
    { class: 'envelope-screen' },
    h(
      'div',
      { class: 'envelope-header' },
      h('p', { class: 'envelope-eyebrow' }, 'You’re invited'),
      h('h1', { class: 'display-md envelope-title' }, title || 'Invitation'),
    ),
    btn,
    hint,
  );

  const triggerOpen = () => {
    if (opening || destroyed) return;
    opening = true;
    btn.disabled = true;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      onOpen?.();
      return;
    }

    root.classList.add('is-opening');
    timer = setTimeout(() => {
      if (!destroyed) onOpen?.();
    }, OPEN_DURATION_MS);
  };

  btn.addEventListener('click', triggerOpen);

  return {
    el: root,
    destroy: () => {
      destroyed = true;
      if (timer) clearTimeout(timer);
    },
  };
}
