// @ts-check
// Plays a command's video, or shows a helpful panel when there is none or it fails.
import { h, clear } from '../lib/dom.js';
import { icon } from './icons.js';
import { embedUrl, watchUrl, mediaErrorMessage } from '../lib/video.js';

/**
 * @param {any} command
 * @param {{app:any, onReplace:(()=>void)|null, onCleanup:(fn:()=>void)=>void}} opts
 *   onReplace is null for people who cannot edit the command (no replace button).
 */
export function videoPlayer(command, { app, onReplace, onCleanup }) {
  const wrap = h('div', { class: 'video', 'data-video-type': command.video?.type || 'none' });
  let objectUrl = '';
  onCleanup(() => { if (objectUrl) URL.revokeObjectURL(objectUrl); });

  const replaceButton = (/** @type {string} */ label) =>
    onReplace ? h('button', { type: 'button', class: 'btn btn-primary', onClick: onReplace }, label) : null;

  function placeholder() {
    clear(wrap);
    wrap.appendChild(
      h('div', { class: 'video-panel', 'data-state': 'empty' },
        icon('video'),
        h('p', { class: 'video-panel-title' }, 'No video yet'),
        h('p', null, "Add a video from your trainer so you can watch this command being performed."),
        replaceButton('Add a video'),
      ),
    );
  }

  /** @param {string} reason */
  function fallback(reason) {
    clear(wrap);
    wrap.appendChild(
      h('div', { class: 'video-panel video-error', role: 'status', 'data-state': 'error' },
        icon('alert'),
        h('p', { class: 'video-panel-title' }, "This video can't be played"),
        h('p', null, reason),
        h('div', { class: 'button-row' },
          h('button', { type: 'button', class: 'btn btn-secondary', onClick: load }, 'Try again'),
          replaceButton('Replace video'),
        ),
      ),
    );
  }

  /** @param {string} src @param {string} [note] */
  function nativeVideo(src, note) {
    clear(wrap);
    const video = h('video', {
      controls: true,
      playsinline: true,
      preload: 'metadata',
      src,
      'aria-label': `${command.name} training video`,
    });
    video.addEventListener('error', () => fallback(mediaErrorMessage(video.error?.code)));
    wrap.appendChild(h('div', { class: 'video-frame' }, video));
    if (note) wrap.appendChild(h('p', { class: 'video-note' }, note));
  }

  /** @param {any} v */
  function embed(v) {
    clear(wrap);
    const providerName = v.provider === 'youtube' ? 'YouTube' : 'Vimeo';
    const start = h('button', {
      type: 'button',
      class: 'video-start',
      onClick: () => {
        if (!navigator.onLine) {
          fallback(`You appear to be offline. ${providerName} videos need an internet connection.`);
          return;
        }
        const frame = h('iframe', {
          src: `${embedUrl(v)}&autoplay=1`,
          title: `${command.name} training video on ${providerName}`,
          allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen',
          allowfullscreen: true,
          referrerpolicy: 'strict-origin-when-cross-origin',
        });
        start.replaceWith(frame);
      },
    }, icon('play'), h('span', null, `Play video from ${providerName}`));
    wrap.appendChild(h('div', { class: 'video-frame' }, start));
    wrap.appendChild(
      h('p', { class: 'video-note' },
        `Loads from ${providerName} only when you press play, and needs internet. `,
        h('a', { href: watchUrl(v), target: '_blank', rel: 'noopener noreferrer' }, `Open on ${providerName}`),
      ),
    );
  }

  async function load() {
    const v = command.video || { type: 'none' };
    if (v.type === 'none') return placeholder();
    if (v.type === 'embed') return embed(v);
    if (v.type === 'url') {
      if (!navigator.onLine && !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(v.url)) {
        return fallback('You appear to be offline. This video streams from the internet.');
      }
      return nativeVideo(v.url, 'Streams from the internet.');
    }
    if (v.type === 'file') {
      clear(wrap);
      wrap.appendChild(h('p', { class: 'video-loading', role: 'status' }, 'Loading video…'));
      try {
        const asset = await app.repo.getVideoAsset(v.assetId);
        if (!asset || !(asset.blob instanceof Blob)) {
          return fallback('The stored video is missing. It may not have been included in a backup. Choose the video file again.');
        }
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        objectUrl = URL.createObjectURL(asset.blob);
        return nativeVideo(objectUrl, 'Stored on this device. Plays offline.');
      } catch (err) {
        console.error(err);
        return fallback('The stored video could not be read from this device.');
      }
    }
    return fallback('This video source is not recognized.');
  }

  load();
  return wrap;
}
