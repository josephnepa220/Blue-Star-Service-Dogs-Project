// Video length limit: stored videos may be up to 1:30 (90 seconds) long.
import { describe, test, assert } from './runner.js';
import { openDatabase, deleteDatabase } from '../src/data/db.js';
import { createRepo } from '../src/data/repo.js';
import { ensureSeed } from '../src/data/seed.js';
import {
  MAX_VIDEO_SECONDS, MAX_VIDEO_BYTES, formatDuration, videoLengthProblem, readVideoDuration, describeVideo,
} from '../src/lib/video.js';

let counter = 0;
async function withRepo(fn) {
  const name = `sdc-video-test-${Date.now()}-${++counter}`;
  const db = await openDatabase(name);
  const repo = createRepo(db);
  try {
    await fn(repo, db);
  } finally {
    db.close();
    await deleteDatabase(name);
  }
}

const canPlayWebm = () => !!document.createElement('video').canPlayType('video/webm');

async function fixture(name) {
  const res = await fetch(`fixtures/${name}`);
  if (!res.ok) throw new Error(`fixture ${name} could not be loaded (${res.status})`);
  const blob = await res.blob();
  return new File([blob], name, { type: 'video/webm' });
}

describe('video length limit', () => {
  test('the limit is a minute and a half, and the size limit is 500 MB', () => {
    assert.equal(MAX_VIDEO_SECONDS, 90);
    assert.equal(MAX_VIDEO_BYTES, 500 * 1024 * 1024);
  });

  test('lengths are written as minutes and seconds', () => {
    assert.equal(formatDuration(0), '0:00');
    assert.equal(formatDuration(7.4), '0:07');
    assert.equal(formatDuration(59.6), '1:00');
    assert.equal(formatDuration(90), '1:30');
    assert.equal(formatDuration(95), '1:35');
    assert.equal(formatDuration(NaN), '');
    assert.equal(formatDuration(-1), '');
  });

  test('videos up to 1:30 pass, and longer ones get a clear message', () => {
    assert.equal(videoLengthProblem(null), null, 'unknown length is not blocked');
    assert.equal(videoLengthProblem(Infinity), null);
    assert.equal(videoLengthProblem(60), null);
    assert.equal(videoLengthProblem(90), null);
    assert.equal(videoLengthProblem(90.4), null, 'a fraction over still rounds to 1:30');
    const msg = videoLengthProblem(95);
    assert.equal(msg, 'This video is 1:35 long. Videos can be up to 1:30. Trim it and choose it again.');
    assert.ok(videoLengthProblem(91));
  });

  test('the length of a real 88-second and 95-second file is read', async () => {
    if (!canPlayWebm()) return; // this browser can't read WebM; the app then allows the file and says so
    const ok = await readVideoDuration(await fixture('length-88s.webm'));
    const long = await readVideoDuration(await fixture('length-95s.webm'));
    assert.ok(ok !== null && Math.abs(ok - 88) < 1.5, `88s file read as ${ok}`);
    assert.ok(long !== null && Math.abs(long - 95) < 1.5, `95s file read as ${long}`);
    assert.equal(videoLengthProblem(ok), null);
    assert.ok(videoLengthProblem(long));
  });

  test('a file that is not a video gives no length instead of hanging', async () => {
    const secs = await readVideoDuration(new File(['not a video'], 'x.webm', { type: 'video/webm' }), { timeoutMs: 3000 });
    assert.equal(secs, null);
  });

  test('saving keeps a video up to 1:30 with its length, and refuses a longer one', () => withRepo(async (repo) => {
    await ensureSeed(repo);
    const sit = await repo.getCommand('sit');
    const file = new File([new Uint8Array([1, 2, 3])], 'sit.webm', { type: 'video/webm' });
    const saved = await repo.saveCommand({ ...sit, video: { type: 'file', pendingFile: file, durationSeconds: 88.04 } });
    assert.equal(saved.video.type, 'file');
    assert.equal(saved.video.durationSeconds, 88);
    assert.ok(describeVideo(saved.video).includes('1:28'), describeVideo(saved.video));
    const err = await assert.rejects(() => repo.saveCommand({ ...saved, video: { type: 'file', pendingFile: file, durationSeconds: 95 } }));
    assert.match(err.errors.video, /1:35 long.*up to 1:30/);
    // The earlier video is still there after the refused save.
    const still = await repo.getCommand('sit');
    assert.equal(still.video.assetId, saved.video.assetId);
    assert.ok(await repo.getVideoAsset(saved.video.assetId));
  }));

  test('videos saved before the limit existed (no length stored) keep working', () => withRepo(async (repo) => {
    await ensureSeed(repo);
    const sit = await repo.getCommand('sit');
    const file = new File([new Uint8Array([4, 5, 6])], 'old.webm', { type: 'video/webm' });
    const saved = await repo.saveCommand({ ...sit, video: { type: 'file', pendingFile: file } });
    assert.equal(saved.video.durationSeconds, undefined);
    const again = await repo.saveCommand({ ...saved, video: saved.video });
    assert.equal(again.video.assetId, saved.video.assetId);
  }));
});
