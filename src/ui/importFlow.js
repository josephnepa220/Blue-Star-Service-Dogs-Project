// @ts-check
// Restoring a backup file. Used by Settings and by the welcome screen.
import { chooseDialog, confirmDialog } from './dialog.js';
import { toast, toastError } from './toast.js';
import { validateBackup } from '../data/backup.js';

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
    if (!(await app.repo.canRestore())) throw new Error('Only a teacher can restore a backup.');
    const c = check.counts;
    const people = c.users ? ` It also has ${plural(c.users, 'account', 'accounts')}.` : '';
    const summary = `This backup has ${plural(c.dogs, 'dog', 'dogs')}, ${plural(c.careTasks, 'care task', 'care tasks')}, ${plural(c.taskCompletions, 'completed or skipped day', 'completed or skipped days')}, ${plural(c.trainingCommands, 'command', 'commands')}, and ${plural(c.trainingSessions, 'practice entry', 'practice entries')}.${people}`;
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
        message: c.users
          ? 'Everything currently in the app on this device, including its accounts, will be deleted and replaced by the backup. You may need to sign in again with an account from the backup.'
          : 'Everything currently in the app on this device will be deleted and replaced by the backup. Accounts on this device are kept, because the backup has none.',
        confirmLabel: 'Replace everything',
        danger: true,
      });
      if (!ok) return false;
    } else {
      const preview = await app.repo.previewImport(data, 'merge');
      const added = Object.values(preview).reduce((n, p) => n + p.added, 0);
      const updated = Object.values(preview).reduce((n, p) => n + p.updated, 0);
      const u = preview.users || {};
      const matched = u.matched ? ` ${plural(u.matched, 'account in the backup matches', 'accounts in the backup match')} an account here by sign-in name, so their tasks, feedback, and homework join that account.` : '';
      const clash = u.conflicts && u.conflicts.length ? ` ${plural(u.conflicts.length, 'account is', 'accounts are')} left out because the sign-in name is used here by a different account type: ${u.conflicts.join(', ')}.` : '';
      const ok = await confirmDialog({
        title: 'Merge backup?',
        message: `${plural(added, 'item', 'items')} will be added and ${updated} updated.${matched}${clash}`,
        confirmLabel: 'Merge',
      });
      if (!ok) return false;
    }
    const res = await app.repo.importData(data, /** @type {'merge'|'replace'} */ (mode));
    // A Replace restore of an older backup can leave the Library empty.
    if (mode === 'replace') await app.restoreBuiltInContent();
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
