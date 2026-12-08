// Blue Star's notes (November 2026): one-time PINs and passwords, email
// resets, demo accounts, profiles with dogs, Training tasks with a command and
// a daily count, and the progress levels. All people here are made up, except
// the demo accounts, whose details come from the notes. Each test uses its own
// throwaway database.
import { describe, test, assert } from './runner.js';
import { openDatabase, deleteDatabase } from '../src/data/db.js';
import { createRepo } from '../src/data/repo.js';
import { createAccounts, maskEmail, RESET_CODE_MINUTES, MAX_FAILED_SIGNINS } from '../src/data/accounts.js';
import { createGuardedRepo } from '../src/data/guard.js';
import { seedDemoAccounts, DEMO_TEACHER, DEMO_STUDENT } from '../src/data/demo.js';
import { pinProblem, passwordProblem, normalizeUsername, validateUser, validateTask, validateTaskCount, PROGRESS_STATES, checkEmail } from '../src/lib/validate.js';
import { suggestLevel, LEVEL_HELP } from '../src/lib/levels.js';
import { buildExport, validateBackup } from '../src/data/backup.js';
import { emailReady } from '../src/lib/email.js';
import { setNow } from '../src/lib/clock.js';

const TODAY = '2026-11-02';
let counter = 0;
const TEACHER = { role: 'teacher', name: 'Test Teacher', username: 'tteacher', password: 'maple-cedar-91' };

/** A device with one teacher (password) and a dog; the teacher is signed in. */
async function withDevice(fn) {
  const name = `sdc-notes-test-${Date.now()}-${++counter}`;
  const db = await openDatabase(name);
  const raw = createRepo(db);
  const accounts = createAccounts(db);
  const repo = createGuardedRepo(raw, accounts);
  setNow(`${TODAY}T10:00:00`);
  try {
    const teacher = (await accounts.createUser(TEACHER, { secret: 'password' })).user;
    const dog = await raw.saveDog({ name: 'Rex' });
    await accounts.authenticate('teacher', TEACHER.username, TEACHER.password);
    await fn({ db, raw, accounts, repo, teacher, dog });
  } finally {
    setNow(null);
    db.close();
    await deleteDatabase(name);
  }
}

describe('notes: PIN set by the teacher, password set by the student', () => {
  test('PINs are numbers only, and passwords have their own rules', () => {
    assert.equal(pinProblem('8569', 'student'), '');
    assert.match(pinProblem('85a9', 'student'), /numbers only/);
    assert.match(pinProblem('856', 'student'), /at least 4 digits/);
    assert.match(pinProblem('8569', 'teacher'), /at least 6 digits/);
    assert.match(pinProblem('123456789', 'teacher'), /8 digits or fewer/);
    assert.equal(passwordProblem('124356'), '', "the demo teacher's password is allowed");
    assert.match(passwordProblem('abc'), /at least 6/);
    assert.match(passwordProblem('password'), /too easy/);
    assert.match(passwordProblem('123456'), /too easy/);
  });

  test('sign-in names ignore spaces, so "joe blue" is joeblue', () => {
    assert.equal(normalizeUsername(' Joe Blue '), 'joeblue');
    const v = validateUser({ role: 'student', name: 'Jessia Blue', username: 'jessia blue', pin: '8569', pinConfirm: '8569' }, { secret: 'pin' });
    assert.ok(v.ok, JSON.stringify(v.errors));
    assert.equal(v.value.username, 'jessiablue');
  });

  test('a teacher adds a student with a one-time PIN; the first sign-in must choose a password', () => withDevice(async ({ accounts, repo, dog }) => {
    const s = await repo.createPerson({ role: 'student', name: 'Student Alpha', username: 'salpha', pin: '4826', pinConfirm: '4826' });
    assert.ok(s.hasOneTimePin && s.needsPassword, 'the account starts with only a PIN');
    await assert.rejects(() => repo.createPerson({ role: 'student', name: 'X', username: 'sx1', pin: 'abcd', pinConfirm: 'abcd' }), /numbers only/);

    const r = await accounts.authenticate('student', 'salpha', '4826');
    assert.ok(r.viaPin, 'signed in with the PIN');
    assert.ok(r.user.needsPassword);
    const blocked = await assert.rejects(() => repo.listTasks(dog.id));
    assert.equal(blocked.code, 'needs_password', 'nothing else works until a password is chosen');
    assert.equal((await repo.whoAmI()).username, 'salpha', 'who is signed in can still be read');

    const short = await assert.rejects(() => repo.setFirstPassword('abc', 'abc'));
    assert.match(short.errors.password, /at least 6/);
  }));

  test('the new password cannot be the PIN or the sign-in name, and the PIN then stops working', () => withDevice(async ({ accounts, repo }) => {
    await repo.createPerson({ role: 'student', name: 'Student Bravo', username: 'sbravo', pin: '735190', pinConfirm: '735190' });
    await accounts.authenticate('student', 'sbravo', '735190');
    const e1 = await assert.rejects(() => repo.setFirstPassword('735190', '735190'));
    assert.match(e1.errors.password, /different from the PIN/);
    const e2 = await assert.rejects(() => repo.setFirstPassword('SBravo', 'SBravo'));
    assert.match(e2.errors.password, /sign-in name/);
    const e3 = await assert.rejects(() => repo.setFirstPassword('river-stone', 'river-stonx'));
    assert.match(e3.errors.passwordConfirm, /do not match/);
    const e4 = await assert.rejects(() => repo.setFirstPassword('river-stone', 'river-stone', 'not-an-email'));
    assert.ok(e4.errors.email);
    const me = await repo.setFirstPassword('river-stone', 'river-stone', 'Bravo@Example.com');
    assert.ok(!me.needsPassword && !me.hasOneTimePin && me.hasPassword);
    assert.equal(me.email, 'bravo@example.com');
    await accounts.signOut();
    await assert.rejects(() => accounts.authenticate('student', 'sbravo', '735190'), /don't match/);
    assert.ok((await accounts.authenticate('student', 'sbravo', 'river-stone')).user, 'the password works');
    await assert.rejects(() => repo.setFirstPassword('another-one', 'another-one'), /already have a password/);
  }));

  test("a teacher's new PIN replaces the old password", () => withDevice(async ({ accounts, repo }) => {
    const s = await repo.createPerson({ role: 'student', name: 'Student Charlie', username: 'scharlie', pin: '5937', pinConfirm: '5937' });
    await accounts.signOut();
    await accounts.authenticate('student', 'scharlie', '5937');
    await repo.setFirstPassword('cedar-path', 'cedar-path');
    await accounts.signOut();
    await accounts.authenticate('teacher', TEACHER.username, TEACHER.password);
    await repo.resetPin(s.id, '6148', '6148');
    await accounts.signOut();
    await assert.rejects(() => accounts.authenticate('student', 'scharlie', 'cedar-path'), /don't match/, 'the forgotten password stops working');
    assert.ok((await accounts.authenticate('student', 'scharlie', '6148')).user.needsPassword, 'the new PIN asks for a new password');
  }));

  test('accounts made before one-time PINs keep their PIN, which becomes their password', () => withDevice(async ({ accounts, db }) => {
    await accounts.createUser({ role: 'student', name: 'Old Student', username: 'sold', pin: '4826' });
    const r = await accounts.authenticate('student', 'sold', '4826');
    assert.ok(!r.viaPin && !r.user.needsPassword, 'no password step for an existing account');
    const stored = (await db.getAllBy('users', 'username', 'sold'))[0];
    assert.ok(stored.passwordHash, 'the old PIN is now the password');
    assert.equal(stored.pinHash, stored.passwordHash, 'and stays where the version before one-time PINs reads it, so going back still signs in');
    assert.ok(!stored.pinOneTime, 'it is not a one-time PIN');
    await accounts.signOut();
    assert.ok((await accounts.authenticate('student', 'sold', '4826')).user, 'and still signs in');
    // Choosing a new password replaces the old PIN everywhere.
    await accounts.setPassword(stored.id, 'cedar-path-31', 'cedar-path-31');
    const changed0 = (await db.getAllBy('users', 'username', 'sold'))[0];
    assert.ok(!changed0.pinHash, 'the old PIN fields are removed');
    const changed = (await db.getAllBy('users', 'username', 'sold'))[0];
    assert.ok(changed.passwordHash && !changed.pinHash, 'the old PIN is gone after a new password');
    await accounts.signOut();
    await assert.rejects(() => accounts.authenticate('student', 'sold', '4826'), /don't match/, 'and stops working');
  }));
});

describe('notes: going back to the version before one-time PINs', () => {
  // That version only knows pinHash. Its "give a new PIN", "change my PIN" and
  // recovery-code reset all write { ...user, pinHash, pinSalt, pinIterations },
  // leaving the password copy this version made in place.
  async function olderVersionSetsPin(accounts, db, username, pin) {
    const tmp = await accounts.createUser({ role: 'student', name: 'Temp', username: `tmp${++counter}`, pin });
    const t = await db.get('users', tmp.user.id);
    const u = (await db.getAllBy('users', 'username', username))[0];
    await db.put('users', { ...u, pinHash: t.pinHash, pinSalt: t.pinSalt, pinIterations: t.pinIterations });
    await db.delete('users', t.id);
  }

  test('a PIN changed on the older version works when this version comes back, and the replaced one does not', () => withDevice(async ({ accounts, db }) => {
    await accounts.createUser({ role: 'student', name: 'Old Student', username: 'sold', pin: '4739' });
    await accounts.authenticate('student', 'sold', '4739');
    await accounts.signOut();
    await olderVersionSetsPin(accounts, db, 'sold', '5182');
    const r = await accounts.authenticate('student', 'sold', '5182');
    assert.ok(r.user && !r.viaPin && !r.user.needsPassword, 'the PIN set on the older version signs in, with no password step');
    await accounts.signOut();
    await assert.rejects(() => accounts.authenticate('student', 'sold', '4739'), /don't match/, 'the replaced PIN no longer works');
    const stored = (await db.getAllBy('users', 'username', 'sold'))[0];
    assert.equal(stored.passwordHash, stored.pinHash, 'the sign-in copied the newer PIN into the password again');
    assert.ok((await accounts.authenticate('student', 'sold', '5182')).user, 'and it keeps working');
  }));

  test('an account that chose a password, then got a new PIN on the older version, signs in with that PIN', () => withDevice(async ({ accounts, db, repo }) => {
    const s = await repo.createPerson({ role: 'student', name: 'Student Echo', username: 'secho', pin: '2468', pinConfirm: '2468' });
    await accounts.signOut();
    await accounts.authenticate('student', 'secho', '2468');
    await accounts.setPassword(s.id, 'echo-river-27', 'echo-river-27');
    await accounts.signOut();
    await olderVersionSetsPin(accounts, db, 'secho', '9173');
    assert.ok((await accounts.authenticate('student', 'secho', '9173')).user, 'the teacher\'s newer PIN works');
    await accounts.signOut();
    await assert.rejects(() => accounts.authenticate('student', 'secho', 'echo-river-27'), /don't match/, 'the password it replaced does not');
  }));

  test('an unchanged account keeps its password, and a one-time PIN is still only a one-time PIN', () => withDevice(async ({ accounts, repo }) => {
    await repo.createPerson({ role: 'student', name: 'Student Fox', username: 'sfox', pin: '1357', pinConfirm: '1357' });
    await accounts.createUser({ role: 'student', name: 'Old Student', username: 'sold', pin: '4739' });
    await accounts.signOut();
    await accounts.authenticate('student', 'sold', '4739');
    await accounts.signOut();
    const again = await accounts.authenticate('student', 'sold', '4739');
    assert.ok(again.user && !again.viaPin, 'same PIN, same password: signs in as before');
    await accounts.signOut();
    const r = await accounts.authenticate('student', 'sfox', '1357');
    assert.ok(r.viaPin && r.user.needsPassword, 'a one-time PIN still asks for a password');
  }));
});

describe('notes: email for "Forgot your password?"', () => {
  test('a code goes to the saved address, works once, and is limited', () => withDevice(async ({ accounts, repo }) => {
    const s = await repo.createPerson({ role: 'student', name: 'Student Delta', username: 'sdelta', pin: '2468', pinConfirm: '2468', email: 'delta@example.com' });
    assert.equal(s.email, 'delta@example.com');
    assert.equal(maskEmail('delta@example.com'), 'de•••@example.com');
    assert.equal(await accounts.startEmailReset('nobody'), null, 'unknown names get nothing');
    const plain = await repo.createPerson({ role: 'student', name: 'No Email', username: 'snoemail', pin: '1357', pinConfirm: '1357' });
    void plain;
    assert.equal(await accounts.startEmailReset('snoemail'), null, 'no address, no code');

    const sent = await accounts.startEmailReset('sdelta');
    assert.equal(sent.to, 'delta@example.com');
    assert.match(sent.code, /^\d{6}$/);
    const wrong = sent.code === '000000' ? '111111' : '000000';
    const e = await assert.rejects(() => accounts.finishEmailReset('sdelta', wrong, 'harbor-light', 'harbor-light'));
    assert.match(e.errors.code, /doesn't match/);
    await accounts.finishEmailReset('sdelta', sent.code, 'harbor-light', 'harbor-light');
    await accounts.signOut();
    assert.ok((await accounts.authenticate('student', 'sdelta', 'harbor-light')).user, 'the new password works');
    const again = await assert.rejects(() => accounts.finishEmailReset('sdelta', sent.code, 'harbor-dark', 'harbor-dark'));
    assert.match(again.errors.code, /run out or was already used/, 'a code works once');

    const late = await accounts.startEmailReset('sdelta');
    setNow(`${TODAY}T10:${String(RESET_CODE_MINUTES + 1).padStart(2, '0')}:00`);
    const expired = await assert.rejects(() => accounts.finishEmailReset('sdelta', late.code, 'harbor-dark', 'harbor-dark'));
    assert.match(expired.errors.code, /run out/, `codes expire after ${RESET_CODE_MINUTES} minutes`);

    const many = await accounts.startEmailReset('sdelta');
    const bad = many.code === '000000' ? '111111' : '000000';
    for (let i = 1; i < MAX_FAILED_SIGNINS; i++) await assert.rejects(() => accounts.finishEmailReset('sdelta', bad, 'harbor-dark', 'harbor-dark'));
    const locked = await assert.rejects(() => accounts.finishEmailReset('sdelta', bad, 'harbor-dark', 'harbor-dark'));
    assert.match(locked.errors.code, /Too many wrong codes/);
    await assert.rejects(() => accounts.finishEmailReset('sdelta', many.code, 'harbor-dark', 'harbor-dark'), undefined, 'the right code no longer works either');
  }));

  test('email sending needs all three EmailJS details', () => {
    assert.ok(!emailReady({}));
    assert.ok(!emailReady({ emailServiceId: 'service_a', emailTemplateId: 'template_b' }));
    assert.ok(emailReady({ emailServiceId: 'service_a', emailTemplateId: 'template_b', emailPublicKey: 'pk' }));
    assert.equal(checkEmail(' Name@Example.COM ').value, 'name@example.com');
    assert.ok(checkEmail('nope').problem);
    assert.equal(checkEmail('').problem, '', 'email is optional');
  });

  test('only a teacher can change the email details', () => withDevice(async ({ accounts, repo }) => {
    await repo.updateSettings({ emailServiceId: 'service_a', emailTemplateId: 'template_b', emailPublicKey: 'pk' });
    await repo.createPerson({ role: 'student', name: 'Student Echo', username: 'secho', pin: '9753', pinConfirm: '9753' });
    await accounts.signOut();
    await accounts.authenticate('student', 'secho', '9753');
    await repo.setFirstPassword('meadow-91', 'meadow-91');
    const e = await assert.rejects(() => repo.updateSettings({ emailServiceId: 'service_evil' }));
    assert.equal(e.code, 'forbidden');
  }));
});

describe('notes: demo accounts', () => {
  test('a new device gets Joe Blue and Jessia Blue, and only once', async () => {
    const name = `sdc-notes-demo-${Date.now()}`;
    const db = await openDatabase(name);
    try {
      const accounts = createAccounts(db);
      assert.ok(await seedDemoAccounts(accounts));
      assert.ok(!(await seedDemoAccounts(accounts)), 'a device with accounts gets none');
      const users = await accounts.listUsers();
      assert.deepEqual(users.map((u) => `${u.role}:${u.username}:${u.demo}`), ['student:jessiablue:true', 'teacher:joeblue:true']);
      assert.ok((await accounts.authenticate('teacher', 'joe blue', DEMO_TEACHER.password)).user, 'joe blue / 124356 signs in');
      await accounts.signOut();
      const j = await accounts.authenticate('student', 'jessia blue', DEMO_STUDENT.pin);
      assert.ok(j.viaPin && j.user.needsPassword, 'Jessia\'s PIN 8569 is a one-time PIN');
    } finally {
      db.close();
      await deleteDatabase(name);
    }
  });

  test("the demo accounts turn off once a teacher's own account works, because their passwords are public", async () => {
    const name = `sdc-notes-demo-off-${Date.now()}`;
    const db = await openDatabase(name);
    try {
      const accounts = createAccounts(db);
      const repo = createGuardedRepo(createRepo(db), accounts);
      await seedDemoAccounts(accounts);
      const joe = await accounts.authenticate('teacher', 'joe blue', DEMO_TEACHER.password);
      assert.equal(joe.demoTurnedOff, 0, 'Joe signing in turns nothing off');
      // Joe adds the real teacher with a one-time PIN.
      const own = await repo.createPerson({ role: 'teacher', name: 'Teacher Hill', username: 'thill', pin: '246813', pinConfirm: '246813' });
      await accounts.signOut();
      const first = await accounts.authenticate('teacher', 'thill', '246813');
      assert.ok(first.viaPin && first.demoTurnedOff === 0, 'the one-time PIN alone does not prove the account works');
      assert.equal((await accounts.listUsers()).filter((u) => u.demo).length, 2, 'both demo accounts still on');
      const saved = await repo.setFirstPassword('birch-river-52', 'birch-river-52');
      assert.equal(saved.demoTurnedOff, 2, 'choosing a password turns both demo accounts off');
      const all = await accounts.listUsers({ includeInactive: true });
      assert.deepEqual(all.filter((u) => u.demo).map((u) => u.active), [false, false]);
      assert.equal(all.find((u) => u.id === own.id).active, true);
      await accounts.signOut();
      await assert.rejects(() => accounts.authenticate('teacher', 'joe blue', DEMO_TEACHER.password), /match a teacher/, 'Joe Blue no longer signs in');
      // A teacher turns Joe back on; the next sign-in with a password turns him off again.
      const back = await accounts.authenticate('teacher', 'thill', 'birch-river-52');
      assert.equal(back.demoTurnedOff, 0, 'nothing left to turn off');
      await repo.updatePerson(all.find((u) => u.username === 'joeblue').id, { active: true });
      assert.ok((await accounts.authenticate('teacher', 'joe blue', DEMO_TEACHER.password)).user, 'Joe is back on and signs in');
      await accounts.signOut();
      assert.equal((await accounts.authenticate('teacher', 'thill', 'birch-river-52')).demoTurnedOff, 1);
      // Jessia went off with Joe the first time.
      await accounts.signOut();
      const sj = await accounts.authenticate('student', 'jessia blue', DEMO_STUDENT.pin).catch((e) => e);
      assert.ok(sj instanceof Error, 'Jessia is off too');
    } finally {
      db.close();
      await deleteDatabase(name);
    }
  });
});

describe('notes: profiles, then dogs', () => {
  test('a teacher chooses the dogs a person works with; unknown dogs are dropped', () => withDevice(async ({ repo, raw, dog }) => {
    const luna = await raw.saveDog({ name: 'Luna' });
    const s = await repo.createPerson({ role: 'student', name: 'Student Fox', username: 'sfox', pin: '8642', pinConfirm: '8642' });
    const p = await repo.updatePerson(s.id, { dogIds: [dog.id, luna.id, 'no-such-dog', dog.id] });
    assert.deepEqual(p.dogIds, [dog.id, luna.id]);
    assert.deepEqual((await repo.getPerson(s.id)).dogIds, [dog.id, luna.id]);
  }));

  test('profile pictures are small images; students change only their own', () => withDevice(async ({ accounts, repo, teacher }) => {
    const photo = 'data:image/jpeg;base64,' + btoa('fake-jpeg');
    const s = await repo.createPerson({ role: 'student', name: 'Student Golf', username: 'sgolf', pin: '1928', pinConfirm: '1928' });
    await assert.rejects(() => repo.updatePerson(s.id, { photo: 'javascript:alert(1)' }), /Choose a photo/);
    await assert.rejects(() => repo.updatePerson(s.id, { photo: `data:image/png;base64,${'A'.repeat(400001)}` }), /too large/);
    await accounts.signOut();
    await accounts.authenticate('student', 'sgolf', '1928');
    await repo.setFirstPassword('forest-trail', 'forest-trail');
    const me = await repo.updateOwnProfile({ photo, email: 'golf@example.com', name: 'Sneaky Rename' });
    assert.equal(me.photo, photo);
    assert.equal(me.name, 'Student Golf', 'a student cannot rename themselves');
    const e = await assert.rejects(() => repo.getPerson(teacher.id));
    assert.equal(e.code, 'forbidden', "a student cannot open someone else's profile");
    await assert.rejects(() => repo.updatePerson(teacher.id, { photo: null }), /not allowed/);
  }));

  test('backups keep accounts that only have a password, never the password itself', () => withDevice(async ({ db }) => {
    const data = await buildExport(db);
    assert.ok(validateBackup(data).ok, validateBackup(data).error);
    assert.ok(!JSON.stringify(data.stores.users).includes(TEACHER.password));
    assert.ok(data.stores.users[0].passwordHash && !data.stores.users[0].pinHash);
  }));
});

describe('notes: Training tasks with a command and a daily count', () => {
  test('a Training task keeps its command and daily goal; other categories drop them', () => {
    const base = { title: 'Practice Sit', startDate: TODAY, commandId: 'sit', targetReps: '20', targetMinutes: '10' };
    const t = validateTask({ ...base, category: 'training' });
    assert.ok(t.ok);
    assert.equal(t.value.commandId, 'sit');
    assert.equal(t.value.targetReps, 20);
    assert.equal(t.value.targetMinutes, 10);
    const w = validateTask({ ...base, category: 'walk' });
    assert.equal(w.value.commandId, null);
    assert.equal(w.value.targetReps, null);
    assert.ok(validateTask({ ...base, category: 'training', targetReps: '1000' }).errors.targetReps);
    assert.ok(validateTask({ ...base, category: 'training', targetMinutes: '-1' }).errors.targetMinutes);
    assert.ok(validateTaskCount({ reps: 'lots' }).errors.reps);
    assert.deepEqual(validateTaskCount({ reps: '15', minutes: '', result: 'good' }).value, { reps: 15, minutes: null, result: 'good' });
  });

  test('a command that is not in the Library is refused', () => withDevice(async ({ repo, dog }) => {
    const e = await assert.rejects(() => repo.createTask(dog.id, { title: 'Practice', category: 'training', startDate: TODAY, commandId: 'no-such-command' }));
    assert.ok(e.errors.commandId);
  }));

  test('marking a Training day done with a count adds practice; undo removes it', () => withDevice(async ({ raw, repo, dog }) => {
    const sit = await raw.saveCommand({ name: 'Sit', categoryId: (await raw.createCategory('Basics')).id, summary: 'Sit.', steps: ['Ask'], successCriteria: ['Sits'] });
    const task = await repo.createTask(dog.id, { title: 'Practice Sit', category: 'training', startDate: TODAY, commandId: sit.id, targetReps: 20, recurrence: { frequency: 'daily', interval: 1 } });
    const c = await repo.setStatus(task.id, TODAY, 'completed', '', { reps: 15, minutes: 10, result: 'good' });
    assert.equal(c.reps, 15);
    let sessions = await repo.listSessions(dog.id, { commandId: sit.id });
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].reps, 15);
    assert.equal(sessions[0].result, 'good');
    assert.equal(sessions[0].practicedOn, TODAY);
    // Changing the count replaces the practice entry instead of adding another.
    await repo.setStatus(task.id, TODAY, 'completed', '', { reps: 20, result: 'okay' });
    sessions = await repo.listSessions(dog.id, { commandId: sit.id });
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].reps, 20);
    // Without "how it went", the count is kept but nothing is added to the log.
    const tomorrow = '2026-11-03';
    await repo.setStatus(task.id, tomorrow, 'completed', '', { reps: 5 });
    assert.equal((await repo.listSessions(dog.id, { commandId: sit.id })).length, 1);
    assert.equal((await repo.listSessions(dog.id, { commandId: sit.id }))[0].practicedOn, TODAY, 'a future day never logs practice in the future');
    await repo.clearStatus(task.id, TODAY);
    assert.equal((await repo.listSessions(dog.id, { commandId: sit.id })).length, 0, 'undo removes the practice entry');
  }));

  test("a task for one student keeps its title out of the practice log other students read", () => withDevice(async ({ raw, repo, dog }) => {
    const sit = await raw.saveCommand({ name: 'Sit', categoryId: (await raw.createCategory('Basics')).id, summary: 'Sit.', steps: ['Ask'], successCriteria: ['Sits'] });
    const s = await repo.createPerson({ role: 'student', name: 'Student Hotel', username: 'shotel', pin: '3141', pinConfirm: '3141' });
    const mine = await repo.createTask(dog.id, { title: 'Hotel: extra Sit after the hallway incident', category: 'training', startDate: TODAY, commandId: sit.id, assigneeId: s.id });
    const all = await repo.createTask(dog.id, { title: 'Practice Sit', category: 'training', startDate: TODAY, commandId: sit.id });
    await repo.setStatus(mine.id, TODAY, 'completed', '', { reps: 10, result: 'good' });
    await repo.setStatus(all.id, TODAY, 'completed', '', { reps: 12, result: 'okay' });
    const notes = (await repo.listSessions(dog.id, { commandId: sit.id })).map((x) => x.note).sort();
    assert.deepEqual(notes, ['From the calendar', 'From the calendar: Practice Sit']);
    assert.ok(!notes.some((n) => n.includes('hallway')), 'the assigned task title is not in any practice note');
  }));

  test('practice entries an older build saved with an assigned task title show it only to that student and teachers', () => withDevice(async ({ db, raw, accounts, repo, dog }) => {
    const sit = await raw.saveCommand({ name: 'Sit', categoryId: (await raw.createCategory('Basics')).id, summary: 'Sit.', steps: ['Ask'], successCriteria: ['Sits'] });
    const india = await repo.createPerson({ role: 'student', name: 'Student India', username: 'sindia', pin: '2718', pinConfirm: '2718' });
    await repo.createPerson({ role: 'student', name: 'Student Juliet', username: 'sjuliet', pin: '1618', pinConfirm: '1618' });
    const mine = await repo.createTask(dog.id, { title: 'India: extra Sit after the hallway incident', category: 'training', startDate: TODAY, commandId: sit.id, assigneeId: india.id });
    const all = await repo.createTask(dog.id, { title: 'Practice Sit', category: 'training', startDate: TODAY, commandId: sit.id });
    await repo.setStatus(mine.id, TODAY, 'completed', '', { reps: 10, result: 'good' });
    await repo.setStatus(all.id, TODAY, 'completed', '', { reps: 12, result: 'okay' });
    // The note the notes build (and older builds) wrote for the assigned task.
    const old = (await raw.listSessions(dog.id, { commandId: sit.id })).find((x) => x.taskCompletionId.startsWith(`${mine.id}|`));
    await db.put('trainingSessions', { ...old, note: `From the calendar: ${mine.title}` });
    const notes = async () => ({
      log: (await repo.listSessions(dog.id, { commandId: sit.id })).map((x) => x.note).sort(),
      history: (await repo.getHistory(dog.id, null, TODAY)).filter((i) => i.kind === 'training').map((i) => i.note).sort(),
    });
    const titled = ['From the calendar: India: extra Sit after the hallway incident', 'From the calendar: Practice Sit'];
    assert.deepEqual(await notes(), { log: titled, history: titled }, 'a teacher sees both titles');
    const hidden = ['From the calendar', 'From the calendar: Practice Sit'];
    for (const [username, pin, password, expected] of [['sjuliet', '1618', 'juliet-pass-16', hidden], ['sindia', '2718', 'india-pass-27', titled]]) {
      await accounts.signOut();
      await accounts.authenticate('student', username, pin);
      await repo.setFirstPassword(password, password);
      assert.deepEqual(await notes(), { log: expected, history: expected }, username);
    }
    assert.equal((await raw.getSession(old.id)).note, `From the calendar: ${mine.title}`, 'the stored note is unchanged, so an older build still reads it');
  }));
});

describe('notes: progress levels', () => {
  test('"Needs improvement" is a level, and every level is explained', () => {
    assert.deepEqual(PROGRESS_STATES.map((p) => p.id), ['not_started', 'learning', 'practicing', 'needs_improvement', 'mastered']);
    for (const p of PROGRESS_STATES) assert.ok(LEVEL_HELP[p.id], p.id);
  });

  test('the suggested level follows the last three practices', () => {
    const s = (...results) => results.map((result, i) => ({ result, practicedOn: `2026-11-0${9 - i}` }));
    assert.equal(suggestLevel([], 'learning'), null);
    assert.equal(suggestLevel(s('good', 'good', 'good'), 'practicing').state, 'mastered');
    assert.equal(suggestLevel(s('good', 'good'), 'learning').state, 'practicing', 'two practices are not enough for Mastered');
    assert.equal(suggestLevel(s('struggled', 'struggled', 'good'), 'mastered').state, 'needs_improvement');
    assert.equal(suggestLevel(s('struggled', 'struggled', 'good'), 'learning').state, 'learning', 'not slipping if never reached');
    assert.equal(suggestLevel(s('okay', 'good', 'struggled'), 'learning').state, 'practicing');
    assert.equal(suggestLevel(s('struggled'), 'not_started').state, 'learning');
    // Only the latest three count: older good days do not hide recent struggles.
    assert.equal(suggestLevel([...s('struggled', 'struggled', 'okay'), { result: 'good', practicedOn: '2026-10-01' }], 'mastered').state, 'needs_improvement');
  });
});
