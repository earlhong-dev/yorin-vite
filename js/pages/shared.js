// Public, mobile-friendly viewer for ONE shared invitation. No sign-in, no navigation into the
// creator's account — it only ever receives the single share document for the token in the URL.

import { getShare, submitRsvp } from '../services/db.js';
import { fetchFileBlob } from '../services/storage.js';
import { button, h, icon } from '../ui/dom.js';
import { createEnvelopeIntro } from '../ui/envelope.js';
import { createMultiFileViewer } from '../ui/file-viewer.js';
import { renderInvitation } from '../ui/render-invitation.js';
import { openRsvpDialog } from '../ui/rsvp-dialog.js';

function unavailable() {
  return h(
    'main',
    { class: 'center-screen shared-unavailable' },
    h('div', { class: 'empty-icon' }, icon('lock', 28)),
    h('h1', { class: 'display-sm' }, 'This invitation isn’t available'),
    h('p', { class: 'muted' }, 'The link may have been turned off, replaced, or deleted by its owner. Please ask them for a new link.'),
  );
}

export default async function shared({ params }) {
  let viewer = null;
  let envelopeIntro = null;
  let activeModal = null;
  let alive = true;
  let hasAutoPrompted = false;
  const stage = h('div', { class: 'shared-stage' }, h('div', { class: 'spinner', role: 'status', 'aria-label': 'Loading invitation' }));
  const footer = h('footer', { class: 'shared-footer muted small' }, 'Made with ', h('a', { href: '#/', rel: 'noopener' }, 'Yorin.vite'));
  const el = h('div', { class: 'shared-page' }, stage, footer);

  (async () => {
    try {
      const share = await getShare(params.token);
      if (!alive) return;
      if (!share) {
        el.replaceChildren(unavailable());
        document.title = 'Invitation unavailable';
        return;
      }
      document.title = `${share.name} — Invitation`;

      const openPrompt = () => {
        if (!alive || activeModal) return;
        activeModal = openRsvpDialog({
          invitationName: share.name,
          onSubmit: (data) => submitRsvp(params.token, data),
          onClose: () => {
            activeModal = null;
          },
        });
      };

      const rsvpBar = h(
        'div',
        { class: 'shared-rsvp-bar', hidden: true },
        button({
          label: 'Respond',
          variant: 'primary',
          className: 'shared-rsvp-btn',
          onClick: openPrompt,
        }),
      );

      const maybeAutoPrompt = () => {
        if (hasAutoPrompted) return;
        hasAutoPrompted = true;
        rsvpBar.hidden = false;
        openPrompt();
      };

      // Start fetching uploaded files in the background while the envelope is shown.
      const files = share.kind === 'uploaded' ? (share.files?.length ? share.files : share.file ? [share.file] : []) : [];
      const filesPromise = share.kind === 'uploaded'
        ? Promise.all(
            files.map((f) =>
              fetchFileBlob(f.path, f.contentType).then((blob) => ({
                blob,
                kind: f.kind,
                name: f.name || share.name,
                width: f.width,
                height: f.height,
              })),
            ),
          )
        : null;
      filesPromise?.catch(() => {});

      const revealInvitation = async () => {
        if (!alive) return;
        envelopeIntro?.destroy?.();
        envelopeIntro = null;

        const animateReveal = () => {
          window.scrollTo({ top: 0, behavior: 'instant' });
          stage.classList.remove('shared-stage-reveal');
          void stage.offsetWidth;
          stage.classList.add('shared-stage-reveal');
        };

        if (share.kind === 'created') {
          rsvpBar.hidden = false;
          stage.replaceChildren(
            h('div', { class: 'shared-invitation' }, renderInvitation(share.design, { label: share.name })),
            rsvpBar,
          );
          animateReveal();
          return;
        }

        stage.replaceChildren(h('div', { class: 'spinner', role: 'status', 'aria-label': 'Opening invitation' }));
        try {
          const loaded = await filesPromise;
          if (!alive) return;
          viewer = createMultiFileViewer(loaded, { defaultLayout: share.viewMode || 'vertical', onReachEnd: maybeAutoPrompt });
          if (loaded.every((item) => item.kind !== 'pdf')) {
            await viewer.ready;
          }
          if (!alive) return;
          if (files.length === 1 && files[0].kind !== 'pdf') {
            rsvpBar.hidden = false;
          } else if (files.length === 1 && files[0].kind === 'pdf') {
            Promise.resolve(viewer.ready).then(() => {
              if (alive && viewer.el.querySelectorAll('.pdf-page').length <= 1) {
                rsvpBar.hidden = false;
              }
            });
          }
          const kindClass = files.length === 1 ? ` shared-file-${files[0].kind}` : '';
          stage.replaceChildren(h('div', { class: `shared-file${kindClass}` }, viewer.el), rsvpBar);
          animateReveal();
        } catch (error) {
          if (!alive) return;
          console.error(error);
          stage.replaceChildren(
            h('div', { class: 'center-screen' }, h('h1', { class: 'display-sm' }, 'Couldn’t load the invitation'), h('p', { class: 'muted' }, 'Please check your connection and try again.'), h('button', { class: 'btn btn-primary', type: 'button', onclick: () => location.reload() }, 'Reload')),
          );
        }
      };

      envelopeIntro = createEnvelopeIntro({
        title: share.name,
        onOpen: revealInvitation,
      });
      stage.replaceChildren(envelopeIntro.el);
    } catch (error) {
      if (!alive) return;
      console.error(error);
      stage.replaceChildren(
        h('div', { class: 'center-screen' }, h('h1', { class: 'display-sm' }, 'Couldn’t load the invitation'), h('p', { class: 'muted' }, 'Please check your connection and try again.'), h('button', { class: 'btn btn-primary', type: 'button', onclick: () => location.reload() }, 'Reload')),
      );
    }
  })();

  return {
    el,
    title: '',
    destroy: () => {
      alive = false;
      activeModal?.close?.();
      envelopeIntro?.destroy?.();
      viewer?.destroy?.();
    },
  };
}
