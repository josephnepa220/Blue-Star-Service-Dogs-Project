// @ts-check
// Video link parsing. The app only ever stores links the user typed; it never
// invents one.

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID = /^\d{6,12}$/;
/** Longest video a teacher can store, in seconds (1:30). Links are not limited. */
export const MAX_VIDEO_SECONDS = 90;
/** Room for a 1:30 clip filmed in 4K on a phone or tablet. */
export const MAX_VIDEO_BYTES = 500 * 1024 * 1024;
export const WARN_VIDEO_BYTES = 150 * 1024 * 1024;

/** "1:05" for 65 seconds. @param {number} seconds */
export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * The message for a video that is too long, or null when it fits. Half a
 * second of slack covers clips trimmed to exactly 1:30.
 * @param {number|null|undefined} seconds
 */
export function videoLengthProblem(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return null;
  if (seconds <= MAX_VIDEO_SECONDS + 0.5) return null;
  return `This video is ${formatDuration(seconds)} long. Videos can be up to ${formatDuration(MAX_VIDEO_SECONDS)}. Trim it and choose it again.`;
}

/**
 * Reads a video file's length in seconds, or null when this browser can't
 * tell (for example a format it can't play).
 * @param {Blob} file @param {{timeoutMs?: number}} [opts]
 * @returns {Promise<number|null>}
 */
export function readVideoDuration(file, { timeoutMs = 10000 } = {}) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    let done = false;
    /** @param {number|null} value */
    const finish = (value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      v.removeAttribute('src');
      v.load();
      URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    const check = () => {
      if (Number.isFinite(v.duration) && v.duration > 0) finish(v.duration);
    };
    v.preload = 'metadata';
    v.muted = true;
    v.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(v.duration) && v.duration > 0) finish(v.duration);
      // Recorded .webm files often report no length until the end is reached.
      else v.currentTime = 1e7;
    });
    v.addEventListener('durationchange', check);
    v.addEventListener('timeupdate', check);
    v.addEventListener('seeked', check);
    v.addEventListener('error', () => finish(null));
    v.src = url;
  });
}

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
  if (v.type === 'file') {
    const len = typeof v.durationSeconds === 'number' ? `, ${formatDuration(v.durationSeconds)}` : '';
    return `Stored on this device: ${v.fileName} (${formatBytes(v.sizeBytes)}${len})`;
  }
  if (v.type === 'embed') return v.provider === 'youtube' ? 'YouTube video (needs internet)' : 'Vimeo video (needs internet)';
  return 'Video link (needs internet)';
}
