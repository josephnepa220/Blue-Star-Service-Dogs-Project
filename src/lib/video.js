// @ts-check
// Video link parsing. The app only ever stores links the user typed; it never
// invents one.

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID = /^\d{6,12}$/;
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
export const WARN_VIDEO_BYTES = 50 * 1024 * 1024;

/**
 * @param {string} raw
 * @returns {{ok:true, value:any} | {ok:false, error:string}}
 */
export function parseVideoInput(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return { ok: false, error: 'Paste a video link.' };
  const notALink = "That doesn't look like a web link. It should start with https://";
  if (/\s/.test(text)) return { ok: false, error: notALink };
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  } catch {
    return { ok: false, error: "That doesn't look like a web link. It should start with https://" };
  }
  const host = url.hostname.toLowerCase().replace(/^www\.|^m\.|^music\./, '');

  if (host === 'youtu.be') {
    const id = url.pathname.slice(1).split('/')[0];
    return YT_ID.test(id) ? ok({ type: 'embed', provider: 'youtube', videoId: id }) : bad('This YouTube link is missing the video ID.');
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    let id = url.searchParams.get('v') || '';
    const m = /^\/(?:embed|shorts|live|v)\/([^/?#]+)/.exec(url.pathname);
    if (!id && m) id = m[1];
    return YT_ID.test(id) ? ok({ type: 'embed', provider: 'youtube', videoId: id }) : bad('This YouTube link is missing the video ID.');
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const id = url.pathname.split('/').filter(Boolean).find((seg) => VIMEO_ID.test(seg)) || '';
    return id ? ok({ type: 'embed', provider: 'vimeo', videoId: id }) : bad('This Vimeo link is missing the video number.');
  }

  const localHost = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
  if ((url.protocol === 'https:' || url.protocol === 'http:') && !localHost && !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(url.hostname)) {
    return bad(notALink);
  }
  if (url.protocol === 'https:' || (url.protocol === 'http:' && localHost)) {
    return ok({ type: 'url', url: url.href });
  }
  if (url.protocol === 'http:') return bad('Use a secure link that starts with https://');
  return bad('Only web links (https://) to a video are supported.');
}

/** @param {any} value */
function ok(value) { return { ok: /** @type {const} */ (true), value }; }
/** @param {string} error */
function bad(error) { return { ok: /** @type {const} */ (false), error }; }

/** @param {{provider:string, videoId:string}} v */
export function embedUrl(v) {
  if (v.provider === 'youtube') return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.videoId)}?rel=0`;
  return `https://player.vimeo.com/video/${encodeURIComponent(v.videoId)}?dnt=1`;
}

/** @param {{provider:string, videoId:string}} v */
export function watchUrl(v) {
  if (v.provider === 'youtube') return `https://www.youtube.com/watch?v=${encodeURIComponent(v.videoId)}`;
  return `https://vimeo.com/${encodeURIComponent(v.videoId)}`;
}

/** The text shown in the editor for an existing link. @param {any} v */
export function videoToInput(v) {
  if (!v) return '';
  if (v.type === 'url') return v.url;
  if (v.type === 'embed') return watchUrl(v);
  return '';
}

/** @param {number|undefined|null} code MediaError code */
export function mediaErrorMessage(code) {
  switch (code) {
    case 1: return 'Playback was stopped before the video loaded.';
    case 2: return 'A network problem stopped the video from loading. Check your internet connection.';
    case 3: return 'The video file is damaged or uses a format this device cannot play.';
    case 4: return 'The video could not be found, or its format is not supported on this device.';
    default: return 'The video could not be played.';
  }
}

/** @param {number} bytes */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

/** Short label describing where a video comes from. @param {any} v */
export function describeVideo(v) {
  if (!v || v.type === 'none') return 'No video yet';
  if (v.type === 'file') return `Stored on this device: ${v.fileName} (${formatBytes(v.sizeBytes)})`;
  if (v.type === 'embed') return v.provider === 'youtube' ? 'YouTube video (needs internet)' : 'Vimeo video (needs internet)';
  return 'Video link (needs internet)';
}
