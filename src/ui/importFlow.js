// @ts-check
// Restoring a backup file. Used by Settings and by the welcome screen.
import { chooseDialog, confirmDialog } from './dialog.js';
import { toast, toastError } from './toast.js';
import { validateBackup, importBackup, previewImport } from '../data/backup.js';

/** @param {File} file */
export async function readJsonFile(file) {
  const text = await file.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("This file couldn't be read. Choose a .json file that was saved by this app.");
  }
}

/** @param {number} n @param {string} one @param {string} many */
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * Validates, asks Merge or Replace, confirms, imports, and reloads app state.
 * @param {any} app @param {File} file @param {(path:string, opts?:any)=>void} navigate
 * @returns {Promise<boolean>} true when data was imported
 */
export async function restoreBackupFile(app, file, navigate) {
  try {
    const data = await readJsonFile(file);
    const check = validateBackup(data);
    if (!check.ok) throw new Error(check.error);
    const c = check.counts;
    const summary = `This backup has ${plural(c.dogs, 'dog', 'dogs')}, ${plural(c.careTasks, 'care task', 'care tasks')}, ${plural(c.taskCompletions, 'completed or skipped day', 'completed or skipped days')}, ${plural(c.trainingCommands, 'command', 'commands')}, and ${plural(c.trainingSessions, 'practice entry', 'practice entries')}.`;
    const mode = await chooseDialog({
      title: 'Restore this backup?',
      message: summary,
      options: [
        { value: 'merge', label: 'Merge with what is here', description: 'Adds anything missing. Keeps the newer copy of anything in both.' },
        { value: 'replace', label: 'Replace everything', description: 'Deletes what is on this device first, then restores the backup.' },
      ],
    });
    if (!mode) return false;
    if (mode === 'replace') {
      const ok = await confirmDialog({
        title: 'Replace everything?',
        message: 'Everything currently in the app on this device will be deleted and replaced by the backup.',
        confirmLabel: 'Replace everything',
        danger: true,
      });
      if (!ok) return false;
    } else {
      const preview = await previewImport(app.db, data, 'merge');
      const added = Object.values(preview).reduce((n, p) => n + p.added, 0);
      const updated = Object.values(preview).reduce((n, p) => n + p.updated, 0);
      const ok = await confirmDialog({
        title: 'Merge backup?',
        message: `${plural(added, 'item', 'items')} will be added and ${updated} updated.`,
        confirmLabel: 'Merge',
      });
      if (!ok) return false;
    }
    const res = await importBackup(app.db, data, /** @type {'merge'|'replace'} */ (mode));
    await app.reload();
    const missing = res.omittedVideoAssets.length
      ? ` ${plural(res.omittedVideoAssets.length, 'large video was', 'large videos were')} not in the backup and need to be added again.`
      : '';
    toast(`Backup restored: ${res.added} added, ${res.updated} updated.${missing}`, { timeout: 9000 });
    navigate(app.dog ? '/' : '/welcome', { replace: true });
    return true;
  } catch (err) {
    toastError(err);
    return false;
  }
}
