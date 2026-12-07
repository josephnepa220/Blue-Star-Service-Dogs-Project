// Accounts, roles, and the guarded data layer. All people and PINs here are
// made up; each test uses its own throwaway database.
import { describe, test, assert } from './runner.js';
import { openDatabase, deleteDatabase } from '../src/data/db.js';
import { createRepo } from '../src/data/repo.js';
import { createAccounts, SESSION_IDLE_MINUTES, MAX_FAILED_SIGNINS } from '../src/data/accounts.js';
import { createGuardedRepo } from '../src/data/guard.js';
import { can, canSeeTask, canManageTask, canSeeFeedback, canEditHomework, PERMISSIONS } from '../src/data/policy.js';
import { hashSecret, pbkdf2Js, toHex, sha256, safeEqual } from '../src/lib/crypto.js';
import { pinProblem, validateUser, validateHomework, homeworkTotalMinutes } from '../src/lib/validate.js';
import { buildExport, importBackup, previewImport, mergeSettings } from '../src/data/backup.js';
import { ensureBlueStarContent, BLUE_STAR_FORMAT } from '../src/data/seed.js';
import { setNow } from '../src/lib/clock.js';
import { addDays } from '../src/lib/dates.js';
import { isOccurrence } from '../src/lib/recurrence.js';

const TODAY = '2026-11-02';
const enc = new TextEncoder();
let counter = 0;

const TEACHER = { role: 'teacher', name: 'Test Teacher', username: 'tteacher', pin: 'maple-cedar-91' };
const STUDENT_A = { role: 'student', name: 'Student Alpha', username: 'salpha', pin: '4826' };
const STUDENT_B = { role: 'student', name: 'Student Bravo', username: 'sbravo', pin: '7351' };

/** Fresh database with a teacher, two students, a dog, and a guarded repo. */
async function withWorld(fn) {
  const name = `sdc-auth-test-${Date.now()}-${++counter}`;
  const db = await openDatabase(name);
  const raw = createRepo(db);
  const accounts = createAccounts(db);
  const repo = createGuardedRepo(raw, accounts);
  setNow(`${TODAY}T10:00:00`);
  try {
    const teacher = (await accounts.createUser(TEACHER)).user;
    const a = (await accounts.createUser(STUDENT_A)).user;
    const b = (await accounts.createUser(STUDENT_B)).user;
    const dog = await raw.saveDog({ name: 'Rex' });
    const as = async (who) => { const u = { teacher: TEACHER, a: STUDENT_A, b: STUDENT_B }[who]; await accounts.authenticate(u.role, u.username, u.pin); };
    await fn({ db, raw, accounts, repo, teacher, a, b, dog, as });
  } finally {
    setNow(null);
    db.close();
    await deleteDatabase(name);
  }
}

const taskInput = (over = {}) => ({ title: 'Practice Back', category: 'training', startDate: TODAY, time: null, recurrence: null, ...over });

describe('crypto: PBKDF2-SHA256', () => {
  test('SHA-256 matches the standard test vector', () => {
    assert.equal(toHex(sha256(enc.encode('abc'))), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  test('the JavaScript version matches published PBKDF2-HMAC-SHA256 vectors', () => {
    const salt = enc.encode('salt');
    assert.equal(toHex(pbkdf2Js(enc.encode('password'), salt, 1)), '120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b');
    assert.equal(toHex(pbkdf2Js(enc.encode('password'), salt, 2)), 'ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43');
    assert.equal(toHex(pbkdf2Js(enc.encode('password'), salt, 4096)), 'c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a');
    assert.equal(toHex(pbkdf2Js(enc.encode('passwd'), salt, 1)), '55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc');
  });
  test('Web Crypto and the JavaScript fallback give the same hash', async () => {
    const salt = '0123456789abcdef0123456789abcdef';
    const web = await hashSecret('4826', salt, 1000);
    const js = await hashSecret('4826', salt, 1000, { forceJs: true });
    assert.equal(web, js);
    assert.equal(web.length, 64);
    assert.ok(web !== await hashSecret('4827', salt, 1000), 'different PINs, different hashes');
  });
  test('safeEqual compares whole strings', () => {
    assert.ok(safeEqual('abcd', 'abcd'));
    assert.ok(!safeEqual('abcd', 'abce'));
    assert.ok(!safeEqual('abc', 'abcd'));
    assert.ok(!safeEqual(undefined, 'abcd'));
  });
});

describe('account validation', () => {
  test('PINs: length by role, and easy ones are refused', () => {
    assert.equal(pinProblem('4826', 'student'), '');
    assert.match(pinProblem('482', 'student'), /at least 4/);
    assert.match(pinProblem('4826', 'teacher'), /at least 6/);
    assert.match(pinProblem('1111', 'student'), /too easy/);
    assert.match(pinProblem('123456', 'teacher'), /too easy/);
  });
  test('sign-in names are normalized and checked', () => {
    const ok = validateUser({ role: 'student', name: ' Alex ', username: ' AlexR ', pin: '4826', pinConfirm: '4826' });
    assert.ok(ok.ok);
    assert.equal(ok.value.username, 'alexr');
    assert.equal(ok.value.name, 'Alex');
    assert.ok(!validateUser({ role: 'admin', name: 'X', username: 'xx1', pin: '4826' }).ok, 'unknown role');
    assert.ok(!validateUser({ role: 'student', name: 'X', username: 'a b', pin: '4826' }).ok, 'space in name');
    assert.equal(validateUser({ role: 'student', name: 'X', username: 'abc', pin: '4826', pinConfirm: '4827' }).errors.pinConfirm, 'The two PINs do not match.');
  });
});

describe('role rules (policy)', () => {
  const teacher = { id: 't', role: 'teacher' };
  const student = { id: 's', role: 'student' };
  test('students cannot manage people, data, or the Library', () => {
    for (const action of ['people.manage', 'data.export', 'data.import', 'data.deleteAll', 'library.manage', 'dogs.manage', 'tasks.assign', 'settings.app', 'homework.review']) {
      assert.ok(!can(student, action), action);
      assert.ok(can(teacher, action), `teacher ${action}`);
    }
    assert.ok(!can({ ...teacher, active: false }, 'people.manage'), 'turned-off accounts can do nothing');
    assert.ok(!can({ id: 'x', role: 'admin' }, 'tasks.create'), 'unknown roles can do nothing');
    assert.ok(Object.keys(PERMISSIONS).length === 2);
  });
  test('task visibility and management', () => {
    const mine = { assigneeId: 's', createdBy: 's' };
    const fromTeacher = { assigneeId: 's', createdBy: 't' };
    const everyone = { assigneeId: null, createdBy: 't' };
    const other = { assigneeId: 'o', createdBy: 't' };
    assert.ok(canSeeTask(student, mine) && canSeeTask(student, fromTeacher) && canSeeTask(student, everyone));
    assert.ok(!canSeeTask(student, other));
    assert.ok(canManageTask(student, mine));
    assert.ok(!canManageTask(student, fromTeacher) && !canManageTask(student, everyone));
    assert.ok(canManageTask(teacher, other));
  });
  test('feedback and homework privacy', () => {
    const task = { assigneeId: null };
    assert.ok(canSeeFeedback(student, { studentId: 's' }, task));
    assert.ok(canSeeFeedback(student, { studentId: null }, task));
    assert.ok(!canSeeFeedback(student, { studentId: 'o' }, task));
    assert.ok(canSeeFeedback(teacher, { studentId: 'o' }, task));
    assert.ok(canEditHomework(student, { studentId: 's' }) && !canEditHomework(student, { studentId: 'o' }));
  });
});

describe('weekly homework validation', () => {
  const week = Array.from({ length: 7 }, (_, i) => addDays('2026-11-02', i));
  test('times and minutes are whole numbers in range and totals add up', () => {
    const ok = validateHomework({ team: 'Alpha and Rex', checks: ['pottied', 'not-a-check'], rows: [{ label: 'Back', days: { [week[0]]: { times: '3', minutes: '15' }, [week[2]]: { times: 1, minutes: 5 } } }] }, week);
    assert.ok(ok.ok);
    assert.deepEqual(ok.value.checks, ['pottied'], 'unknown checks are dropped');
    assert.equal(homeworkTotalMinutes(ok.value), 20);
    const bad = validateHomework({ rows: [{ label: 'Back', days: { [week[0]]: { times: '-1', minutes: '2.5' } } }] }, week);
    assert.ok(!bad.ok);
    assert.ok(Object.keys(bad.errors).some((k) => k.endsWith('-times')) && Object.keys(bad.errors).some((k) => k.endsWith('-minutes')));
    assert.ok(!validateHomework({ rows: [{ label: '', days: {} }] }, week).ok, 'rows need a name');
  });
  test('times go up to 999, so the manual\'s "at least 100 times a day" fits', () => {
    const cell = (times) => validateHomework({ rows: [{ label: 'Dog name recall', days: { [week[0]]: { times, minutes: 20 } } }] }, week);
    const hundred = cell('100');
    assert.ok(hundred.ok, '100 is accepted');
    assert.equal(hundred.value.rows[0].days[week[0]].times, 100);
    const most = cell(999);
    assert.ok(most.ok, '999 is accepted');
    assert.equal(most.value.rows[0].days[week[0]].times, 999);
    const over = cell('1000');
    assert.ok(!over.ok, '1000 is too many');
    assert.equal(over.errors[`cell-0-${week[0]}-times`], 'Times must be a whole number from 0 to 999.');
  });
});

describe('accounts and sessions', () => {
  test('wrong PIN, wrong role, and unknown names all get the same message', () => withWorld(async ({ accounts }) => {
    const e1 = await assert.rejects(() => accounts.authenticate('student', 'salpha', '0000'));
    const e2 = await assert.rejects(() => accounts.authenticate('teacher', 'salpha', '4826'));
    const e3 = await assert.rejects(() => accounts.authenticate('teacher', 'nobody', 'whatever1'));
    assert.equal(e1.code, 'invalid');
    assert.equal(e2.message.replace('a teacher', 'X'), e3.message.replace('a teacher', 'X'));
    assert.ok(!(await accounts.currentSession()).user, 'nobody is signed in');
    const ok = await accounts.authenticate('student', ' SALPHA ', '4826');
    assert.equal(ok.user.role, 'student');
    assert.equal(ok.user.pinHash, undefined, 'secrets never leave the accounts module');
  }));

  test('choosing Teacher Login never grants teacher access', () => withWorld(async ({ accounts, repo }) => {
    await assert.rejects(() => accounts.authenticate('teacher', STUDENT_A.username, STUDENT_A.pin), /match a teacher/);
    await accounts.authenticate('student', STUDENT_A.username, STUDENT_A.pin);
    assert.equal((await repo.whoAmI()).role, 'student');
    await assert.rejects(() => repo.listPeople().then(() => repo.createPerson({ ...STUDENT_B, username: 'sneaky1' })), /not allowed/);
  }));

  test(`${MAX_FAILED_SIGNINS} wrong PINs lock that name for a minute`, () => withWorld(async ({ accounts }) => {
    for (let i = 0; i < MAX_FAILED_SIGNINS; i++) await assert.rejects(() => accounts.authenticate('student', 'salpha', '0000'));
    const e = await assert.rejects(() => accounts.authenticate('student', 'salpha', '4826'), /Too many tries/);
    assert.equal(e.code, 'locked');
    setNow(`${TODAY}T10:01:05`);
    assert.ok((await accounts.authenticate('student', 'salpha', '4826')).user, 'works again after the wait');
  }));

  test('sessions end after inactivity, after 12 hours, and on sign-out', () => withWorld(async ({ accounts, as }) => {
    await as('a');
    setNow(`${TODAY}T10:${String(SESSION_IDLE_MINUTES - 1).padStart(2, '0')}:00`);
    assert.ok((await accounts.currentSession()).user, 'still signed in just before the limit');
    setNow(`${TODAY}T11:15:00`);
    const r = await accounts.currentSession();
    assert.equal(r.user, null);
    assert.equal(r.reason, 'expired');
    await as('a');
    // Busy all day: a tap every 20 minutes. The session still ends at 12 hours.
    const start = Date.parse(`${TODAY}T11:15:00`);
    for (let m = 20; m < 12 * 60; m += 20) {
      setNow(new Date(start + m * 60000));
      await accounts.touch();
      assert.ok((await accounts.currentSession()).user, `still signed in after ${m} busy minutes`);
    }
    setNow(new Date(start + (12 * 60 + 1) * 60000));
    assert.equal((await accounts.currentSession()).reason, 'expired', '12-hour maximum');
    setNow(`${TODAY}T10:00:00`);
    await as('a');
    setNow(`${TODAY}T11:00:00`);
    await accounts.touch();
    assert.equal((await accounts.currentSession()).reason, 'expired', 'a tap after the idle limit does not revive the session');
    setNow(`${TODAY}T10:00:00`);
    await as('a');
    await accounts.signOut();
    assert.equal((await accounts.currentSession()).reason, 'signed_out');
  }));

  test('checking the session is not activity, so an untouched device signs out after 30 minutes', () => withWorld(async ({ accounts, as }) => {
    await as('a');
    for (const t of ['10:05', '10:10', '10:15', '10:20', '10:25']) {
      setNow(`${TODAY}T${t}:00`);
      assert.ok((await accounts.currentSession()).user, `checked at ${t}`);
    }
    setNow(`${TODAY}T10:31:00`);
    assert.equal((await accounts.currentSession()).reason, 'expired', 'the once-a-minute check never kept the session alive');
  }));

  test('two quick requests for the same sign-in name make one account', () => withWorld(async ({ accounts }) => {
    const input = { role: 'student', name: 'Student Charlie', username: 'scharlie', pin: '5937', pinConfirm: '5937' };
    const results = await Promise.allSettled([accounts.createUser(input), accounts.createUser(input), accounts.createUser(input)]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.ok(results.filter((r) => r.status === 'rejected').every((r) => r.reason.errors.username.includes('already taken')));
    assert.equal(await accounts.countUsers(), 4);
  }));

  test('turning an account off ends its session and blocks sign-in', () => withWorld(async ({ accounts, repo, a, as }) => {
    await as('a');
    await accounts.signOut();
    await as('teacher');
    await repo.updatePerson(a.id, { active: false });
    await assert.rejects(() => accounts.authenticate('student', 'salpha', '4826'), /don't match/);
    const me = await repo.whoAmI();
    await assert.rejects(() => repo.updatePerson(me.id, { active: false }), /your own account/);
  }));

  test('a teacher recovery code resets the PIN once', () => withWorld(async ({ accounts }) => {
    const { recoveryCode } = await accounts.createUser({ role: 'teacher', name: 'Second Teacher', username: 'tsecond', pin: 'oak-birch-27' }, { withRecoveryCode: true });
    assert.match(recoveryCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const next = await accounts.recoverWithCode('tsecond', recoveryCode.toLowerCase(), 'pine-elm-638', 'pine-elm-638');
    assert.ok(next && next !== recoveryCode, 'a new code replaces the used one');
    await assert.rejects(() => accounts.recoverWithCode('tsecond', recoveryCode, 'pine-elm-639', 'pine-elm-639'), /don't match/);
    assert.ok((await accounts.authenticate('teacher', 'tsecond', 'pine-elm-638')).user);
  }));
});

describe('guarded data layer: cross-role denial', () => {
  test('signed-out and expired sessions are refused', () => withWorld(async ({ repo, dog, as }) => {
    const e = await assert.rejects(() => repo.listTasks(dog.id));
    assert.equal(e.code, 'signed_out');
    await as('a');
    setNow(`${TODAY}T12:00:00`);
    const e2 = await assert.rejects(() => repo.listTasks(dog.id));
    assert.equal(e2.code, 'expired');
  }));

  test('students see only their own and everyone tasks', () => withWorld(async ({ repo, accounts, dog, a, b, as }) => {
    await as('teacher');
    const forA = await repo.createTask(dog.id, taskInput({ title: 'For A', assigneeId: a.id }));
    const forB = await repo.createTask(dog.id, taskInput({ title: 'For B', assigneeId: b.id }));
    await repo.createTask(dog.id, taskInput({ title: 'For everyone' }));
    assert.equal(forA.createdBy, (await repo.whoAmI()).id);
    await accounts.signOut();
    await as('a');
    const titles = (await repo.getOccurrences(dog.id, TODAY, TODAY)).map((o) => o.title).sort();
    assert.deepEqual(titles, ['For A', 'For everyone']);
    assert.equal(await repo.getTask(forB.id), null, 'cannot open another student’s task');
    assert.equal(await repo.getOccurrence(forB.id, TODAY), null);
    await assert.rejects(() => repo.setStatus(forB.id, TODAY, 'completed'), /no longer exists/);
    await assert.rejects(() => repo.updateTask(forA.id, taskInput({ title: 'Changed' })), /Only a teacher/);
    await assert.rejects(() => repo.deleteOccurrence(forA.id, TODAY, 'all'), /Only a teacher/);
    // Teacher filter by student works too.
    await accounts.signOut();
    await as('teacher');
    const onlyB = (await repo.getOccurrences(dog.id, TODAY, TODAY, { studentId: b.id })).map((o) => o.title).sort();
    assert.deepEqual(onlyB, ['For B', 'For everyone']);
  }));

  test('students can add tasks only for themselves, and teachers can assign only to current students', () => withWorld(async ({ repo, accounts, dog, a, b, teacher, as }) => {
    await as('a');
    await assert.rejects(() => repo.createTask(dog.id, taskInput({ assigneeId: b.id })), /only add tasks for themselves/);
    const own = await repo.createTask(dog.id, taskInput({ title: 'My practice' }));
    assert.equal(own.assigneeId, a.id, 'assigned to themselves automatically');
    assert.ok((await repo.taskAbilities(own)).manage, 'they can change their own task');
    await repo.updateTask(own.id, taskInput({ title: 'My practice, longer' }));
    await accounts.signOut();
    await as('teacher');
    await assert.rejects(() => repo.createTask(dog.id, taskInput({ assigneeId: teacher.id })), /current student/);
    const forB = await repo.createTask(dog.id, taskInput({ title: 'For B', assigneeId: b.id, recurrence: { frequency: 'daily', interval: 1 } }));
    await repo.updatePerson(b.id, { active: false });
    await assert.rejects(() => repo.createTask(dog.id, taskInput({ assigneeId: b.id })), /current student/);
    await repo.updateTask(forB.id, taskInput({ title: 'For B, renamed', recurrence: { frequency: 'daily', interval: 1 } }));
    assert.equal((await repo.getTask(forB.id)).assigneeId, b.id, 'a task can still be edited after its student is turned off');
    // One-day edits cannot change series-level fields.
    const tomorrow = addDays(TODAY, 1);
    await assert.rejects(() => repo.editOccurrence(forB.id, tomorrow, 'one', taskInput({ title: 'X', startDate: tomorrow, assigneeId: a.id })), /applies to every day/);
    await assert.rejects(() => repo.editOccurrence(forB.id, tomorrow, 'one', taskInput({ title: 'X', startDate: tomorrow, category: 'walk' })), /applies to every day/);
    await repo.editOccurrence(forB.id, tomorrow, 'one', taskInput({ title: 'Just tomorrow', startDate: tomorrow }));
    assert.equal((await repo.getOccurrence(forB.id, tomorrow)).title, 'Just tomorrow');
  }));

  test("only teachers choose what a task counts as on Home's Monthly prevention", () => withWorld(async ({ repo, accounts, dog, a, as }) => {
    await as('a');
    const own = await repo.createTask(dog.id, taskInput({ title: 'My heartworm', category: 'medication', careItem: 'heartworm-prevention' }));
    assert.equal(own.careItem, null, "a student's task never counts as prevention");
    await accounts.signOut();
    await as('teacher');
    const hw = await repo.createTask(dog.id, taskInput({ title: 'Heartworm prevention', category: 'medication', assigneeId: a.id, careItem: 'heartworm-prevention' }));
    assert.equal(hw.careItem, 'heartworm-prevention');
    await repo.updateTask(own.id, { careItem: 'flea-tick-prevention' });
    assert.equal((await repo.getTask(own.id)).careItem, 'flea-tick-prevention', 'a teacher can link any task');
    await accounts.signOut();
    await as('a');
    await repo.updateTask(own.id, taskInput({ title: 'My flea pill', category: 'medication', careItem: null }));
    const after = await repo.getTask(own.id);
    assert.equal(after.title, 'My flea pill');
    assert.equal(after.careItem, 'flea-tick-prevention', 'a student edit keeps what the teacher chose');
  }));

  test('only teachers sign off a command, and a progress update cannot set or clear one', () => withWorld(async ({ repo, raw, accounts, dog, teacher, as }) => {
    const { id: sit } = await raw.saveCommand({ name: 'Sit', summary: 'Sit.', steps: 'Ask.', successCriteria: 'Sits.', categoryId: (await raw.createCategory('Basics')).id });
    await as('a');
    await assert.rejects(() => repo.signOff(dog.id, sit, true), /not allowed/);
    await repo.updateProgress(dog.id, sit, { state: 'learning', signOff: { trainerId: 'me', trainerName: 'Me', signedOn: TODAY } });
    const p = await repo.getProgress(dog.id, sit);
    assert.equal(p.state, 'learning', 'the allowed part is saved');
    assert.equal(p.signOff, undefined, 'a student cannot write a sign-off');
    await accounts.signOut();
    await as('teacher');
    const signed = await repo.signOff(dog.id, sit, true);
    assert.deepEqual(signed.signOff, { trainerId: teacher.id, trainerName: TEACHER.name, signedOn: TODAY }, "the teacher's own account is recorded");
    await accounts.signOut();
    await as('a');
    await repo.updateProgress(dog.id, sit, { signOff: null });
    assert.ok((await repo.getProgress(dog.id, sit)).signOff, 'or remove one');
    await assert.rejects(() => repo.signOff(dog.id, sit, false), /not allowed/);
  }));

  test('completion and feedback are independent and private', () => withWorld(async ({ repo, accounts, dog, a, as }) => {
    await as('teacher');
    const everyone = await repo.createTask(dog.id, taskInput({ title: 'Everyone task' }));
    const fb = await repo.addFeedback({ taskId: everyone.id, occurrenceDate: TODAY, studentId: a.id, body: 'Nice heel work, Alpha.' });
    assert.equal(fb.studentId, a.id);
    assert.equal((await repo.getOccurrence(everyone.id, TODAY)).status, 'pending', 'feedback does not complete the task');
    await accounts.signOut();
    await as('b');
    assert.equal((await repo.listFeedback(everyone.id)).length, 0, 'Bravo cannot see feedback meant for Alpha');
    await repo.setStatus(everyone.id, TODAY, 'completed');
    assert.equal((await repo.listFeedback(everyone.id)).length, 0, 'completing adds no feedback');
    await accounts.signOut();
    await as('a');
    const mine = await repo.listFeedback(everyone.id);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].authorName, 'Test Teacher');
    await assert.rejects(() => repo.clearStatus(everyone.id, TODAY), /Only the person who marked this day/);
    const own = await repo.addFeedback({ taskId: everyone.id, occurrenceDate: TODAY, studentId: 'someone-else', body: 'Question about this.' });
    assert.equal(own.studentId, a.id, 'student feedback is always about themselves');
    await assert.rejects(() => repo.addFeedback({ taskId: everyone.id, occurrenceDate: TODAY, body: '' }), /Write your comment/);
  }));

  test('students cannot manage people, the Library, dogs, or backups', () => withWorld(async ({ repo, dog, b, as }) => {
    await as('a');
    const denied = [
      () => repo.createPerson({ ...STUDENT_B, username: 'another1' }),
      () => repo.resetPin(b.id, '9999', '9999'),
      () => repo.updatePerson(b.id, { active: false }),
      () => repo.saveStandardTask({ name: 'X', description: 'Y' }),
      () => repo.deleteStandardTask('bss-alarm-clock'),
      () => repo.saveManualSection({ title: 'X', body: 'Y' }),
      () => repo.importManualPack({ format: 'sdc-manual-pack', sections: [{ id: 'a', title: 'A', body: 'B' }] }),
      () => repo.saveCommand({ name: 'X' }),
      () => repo.saveDog({ name: 'Other' }),
      () => repo.deleteDogPermanently(dog.id),
      () => repo.exportData(),
      () => repo.importData({}, 'replace'),
      () => repo.deleteAllData(),
      () => repo.updateSettings({ showSampleContent: false }),
      () => repo.reviewHomework('x', 'Good'),
      () => repo.saveHomework({ dogId: dog.id, studentId: b.id, weekStart: TODAY, rows: [] }),
      () => repo.getHomework(dog.id, b.id, TODAY),
    ];
    for (const [i, fn] of denied.entries()) {
      const e = await assert.rejects(fn, undefined, `call ${i + 1} should be refused`);
      assert.equal(e.code, 'forbidden', `call ${i + 1}: ${e.message}`);
    }
    // Display settings are allowed.
    await repo.updateSettings({ textSize: 'large' });
    assert.equal((await repo.getSettings()).textSize, 'large');
  }));

  test('homework: students fill in their own week, teachers review', () => withWorld(async ({ repo, accounts, dog, a, as }) => {
    await as('a');
    const hw = await repo.saveHomework({ dogId: dog.id, studentId: a.id, weekStart: TODAY, team: 'Alpha and Rex', checks: ['pottied'], rows: [{ label: 'Back', days: { [TODAY]: { times: 2, minutes: 10 } } }] });
    assert.equal(homeworkTotalMinutes(hw), 10);
    await accounts.signOut();
    await as('teacher');
    const list = await repo.listHomework(dog.id);
    assert.equal(list.length, 1);
    const reviewed = await repo.reviewHomework(hw.id, 'Good consistency.');
    assert.equal(reviewed.review, 'Good consistency.');
    await accounts.signOut();
    await as('b');
    assert.equal((await repo.listHomework(dog.id)).length, 0, 'Bravo sees only their own homework');
  }));

  test('merging a backup moves records onto the matching account here', () => withWorld(async ({ db, raw, accounts, dog, a }) => {
    // Device 1 is this world. Make a task, feedback, and homework for Student Alpha.
    const task = await raw.createTask(dog.id, taskInput({ title: 'From device 1', assigneeId: a.id }));
    await raw.addFeedback({ taskId: task.id, occurrenceDate: TODAY, studentId: a.id, authorId: a.id, authorRole: 'student', body: 'Question from device 1' });
    await raw.saveHomework({ dogId: dog.id, studentId: a.id, weekStart: TODAY, rows: [{ label: 'Back', days: { [TODAY]: { times: 1, minutes: 5 } } }] });
    const data = JSON.parse(JSON.stringify(await buildExport(db)));
    // Device 2 has its own Student Alpha (different id) and a teacher whose
    // sign-in name matches a student in the backup.
    const name2 = `sdc-auth-test-merge-${Date.now()}-${++counter}`;
    const db2 = await openDatabase(name2);
    try {
      const accounts2 = createAccounts(db2);
      const a2 = (await accounts2.createUser(STUDENT_A)).user;
      await accounts2.createUser({ role: 'teacher', name: 'Other Teacher', username: STUDENT_B.username, pin: 'cedar-oak-58' });
      const preview = await previewImport(db2, data, 'merge');
      assert.equal(preview.users.matched, 1);
      assert.deepEqual(preview.users.conflicts, [STUDENT_B.username]);
      const res = await importBackup(db2, data, 'merge');
      assert.equal(res.matchedAccounts, 1);
      const tasks = await db2.getAll('careTasks');
      assert.equal(tasks.find((t) => t.title === 'From device 1').assigneeId, a2.id, 'the task now belongs to the student here');
      const fb = await db2.getAll('taskFeedback');
      assert.equal(fb[0].studentId, a2.id);
      assert.equal(fb[0].authorId, a2.id);
      const hw = await db2.getAll('homework');
      assert.equal(hw.length, 1);
      assert.equal(hw[0].studentId, a2.id);
      assert.equal(hw[0].id, `${dog.id}|${a2.id}|${TODAY}`);
      const users = await db2.getAll('users');
      assert.equal(users.filter((u) => u.username === STUDENT_A.username).length, 1, 'no duplicate sign-in names');
      assert.equal(users.filter((u) => u.username === STUDENT_B.username).length, 1);
      assert.equal(users.find((u) => u.username === STUDENT_B.username).role, 'teacher', 'the account here is kept');
      assert.ok(users.some((u) => u.username === TEACHER.username), 'new accounts are added');
    } finally {
      db2.close();
      await deleteDatabase(name2);
    }
  }));

  test('backups carry accounts but never sessions, and an account-less backup keeps current accounts', () => withWorld(async ({ db, accounts, as }) => {
    await as('teacher');
    const data = JSON.parse(JSON.stringify(await buildExport(db)));
    assert.equal(data.schemaVersion, 3);
    assert.equal(data.stores.users.length, 3);
    assert.equal(data.stores.authState, undefined);
    const noUsers = { ...data, schemaVersion: 1, stores: { ...data.stores, users: [] } };
    await importBackup(db, noUsers, 'replace');
    assert.equal(await accounts.countUsers(), 3, 'accounts kept');
    const clash = { ...data, stores: { ...data.stores, users: [{ ...data.stores.users[0], id: 'different-id' }] } };
    await importBackup(db, clash, 'merge');
    assert.equal(await accounts.countUsers(), 3, 'an incoming account with a taken sign-in name is skipped');
  }));
});

describe('review fixes', () => {
  test('a tap that races Sign out never brings the session back', () => withWorld(async ({ accounts, as }) => {
    await as('a');
    // Two minutes since the last activity, so touch() wants to write.
    setNow(`${TODAY}T10:02:00`);
    const touching = accounts.touch();
    const signingOut = accounts.signOut();
    await Promise.all([touching, signingOut]);
    assert.equal((await accounts.currentSession()).reason, 'signed_out');
  }));

  test('students get names only for themselves, teachers, and people on tasks they can see', () => withWorld(async ({ raw, accounts, repo, dog, a, b, teacher, as }) => {
    const c = (await accounts.createUser({ role: 'student', name: 'Student Charlie', username: 'scharlie', pin: '5937' })).user;
    const d = (await accounts.createUser({ role: 'student', name: 'Student Delta', username: 'sdelta', pin: '6148' })).user;
    await accounts.updateUser(d.id, { active: false });
    const shared = await raw.createTask(dog.id, taskInput({ title: 'Everyone walk', category: 'walk' }));
    await raw.setStatus(shared.id, TODAY, 'completed', '', { completedBy: b.id });
    const cOnly = await raw.createTask(dog.id, taskInput({ title: 'Charlie only', assigneeId: c.id }));
    await raw.setStatus(cOnly.id, TODAY, 'completed', '', { completedBy: c.id });
    await as('a');
    const ids = (await repo.peopleNames()).map((p) => p.id).sort();
    assert.deepEqual(ids, [a.id, b.id, teacher.id].sort(), 'self, the teacher, and the student who marked a shared task');
    assert.ok(!ids.includes(c.id), "a student on another student's task is left out");
    assert.ok(!ids.includes(d.id), 'turned-off accounts are left out');
    // A task Charlie added, which a teacher then opened to everyone: Alpha
    // sees who added it, not "Former account".
    await accounts.signOut();
    const byC = await raw.createTask(dog.id, taskInput({ title: 'Added by Charlie', assigneeId: c.id }), { createdBy: c.id });
    await raw.updateTask(byC.id, { assigneeId: null });
    await as('a');
    assert.ok((await repo.peopleNames()).some((p) => p.id === c.id), 'the person who added a task Alpha can see is named');
    await accounts.signOut();
    await as('teacher');
    assert.equal((await repo.peopleNames()).length, 5, 'teachers still get everyone');
  }));

  test("names carry the dogs on each profile, so screens can say whose dog it is, without showing students anyone new", () => withWorld(async ({ accounts, repo, dog, a, b, teacher, as }) => {
    const c = (await accounts.createUser({ role: 'student', name: 'Student Charlie', username: 'scharlie', pin: '5937' })).user;
    await accounts.updateUser(a.id, { dogIds: [dog.id] });
    await accounts.updateUser(c.id, { dogIds: [dog.id] });
    await as('teacher');
    const all = new Map((await repo.peopleNames()).map((p) => [p.id, p]));
    assert.deepEqual(all.get(a.id).dogIds, [dog.id], "a teacher sees Alpha's dog");
    assert.deepEqual(all.get(c.id).dogIds, [dog.id], "and Charlie's");
    assert.deepEqual(all.get(b.id).dogIds, [], 'no dogs is an empty list');
    assert.ok(!('pinHash' in all.get(a.id)) && !('passwordHash' in all.get(a.id)), 'still no secrets');
    await accounts.signOut();
    await as('a');
    const mine = new Map((await repo.peopleNames()).map((p) => [p.id, p]));
    assert.deepEqual(mine.get(a.id).dogIds, [dog.id], 'Alpha sees her own dog');
    assert.ok(!mine.has(c.id), 'Charlie shares the dog but is not on anything Alpha can see, so Alpha is not told about him');
    assert.ok(mine.has(teacher.id));
  }));

  test(`changing your own password locks after ${MAX_FAILED_SIGNINS} wrong current passwords`, () => withWorld(async ({ repo, as }) => {
    await as('a');
    for (let i = 1; i < MAX_FAILED_SIGNINS; i++) {
      const e = await assert.rejects(() => repo.changeOwnPassword('0000', 'river-9137', 'river-9137'));
      assert.match(e.errors.currentPassword, /not your current password/, `try ${i}`);
    }
    const locked = await assert.rejects(() => repo.changeOwnPassword('0000', 'river-9137', 'river-9137'));
    assert.equal(locked.code, 'locked');
    const still = await assert.rejects(() => repo.changeOwnPassword(STUDENT_A.pin, 'river-9137', 'river-9137'));
    assert.equal(still.code, 'locked', 'the right password is refused while locked');
    setNow(`${TODAY}T10:02:00`);
    await repo.changeOwnPassword(STUDENT_A.pin, 'river-9137', 'river-9137');
  }));

  test('a recovery attempt hashes the code even for unknown and student names', () => withWorld(async ({ accounts }) => {
    // The same work is done whatever the name, so timing does not reveal which
    // names are teachers with a recovery code. Compare the total time of eight
    // tries for an unknown name with a real teacher's, leaving out each side's
    // slowest try. Totals, not single tries: some browsers (Firefox) round
    // timers to about 1 ms, which is as long as one try.
    const { recoveryCode } = await accounts.createUser({ role: 'teacher', name: 'Second Teacher', username: 'tsecond', pin: 'oak-birch-27' }, { withRecoveryCode: true });
    const time = async (name, code) => {
      const tries = [];
      for (let i = 0; i < 8; i++) {
        const t0 = performance.now();
        await accounts.recoverWithCode(name, code, 'pine-elm-638', 'pine-elm-638').catch(() => {});
        tries.push(performance.now() - t0);
        setNow(`${TODAY}T1${i}:00:00`);
      }
      tries.sort((a, b) => a - b);
      return tries.slice(0, -1).reduce((a, b) => a + b, 0);
    };
    const wrong = recoveryCode.replace(/^./, (ch) => (ch === 'A' ? 'B' : 'A'));
    const teacherTime = await time('tsecond', wrong);
    const unknownTime = await time('nobody-here', wrong);
    const studentTime = await time(STUDENT_A.username, wrong);
    assert.ok(unknownTime > teacherTime * 0.5, `unknown name ${unknownTime.toFixed(1)} ms vs teacher ${teacherTime.toFixed(1)} ms`);
    assert.ok(studentTime > teacherTime * 0.5, `student name ${studentTime.toFixed(1)} ms vs teacher ${teacherTime.toFixed(1)} ms`);
  }));

  test("merging another device's backup keeps a teacher's edits to Blue Star tasks and manual sections", () => withWorld(async ({ db, raw }) => {
    const pack = { format: BLUE_STAR_FORMAT, version: 'test-1', standardTasks: [{ id: 'bss-test-back', name: 'Back', description: 'Dog backs up.' }] };
    setNow(`${TODAY}T08:00:00`);
    await ensureBlueStarContent(raw, pack);
    await db.put('manualSections', { id: 'manual-test', title: 'Test section', body: 'Original text.', sortOrder: 1, source: 'manual-pack', createdAt: `${TODAY}T08:00:00`, updatedAt: `${TODAY}T08:00:00` });
    setNow(`${TODAY}T09:00:00`);
    await raw.saveStandardTask({ id: 'bss-test-back', name: 'Back (edited)', description: 'Dog backs up three steps.' });
    await raw.saveManualSection({ id: 'manual-test', title: 'Test section', body: 'Edited text.' });
    // Device 2 was set up later and has the untouched copies.
    const name2 = `sdc-auth-test-seed-${Date.now()}-${++counter}`;
    const db2 = await openDatabase(name2);
    try {
      setNow(`${TODAY}T12:00:00`);
      await ensureBlueStarContent(createRepo(db2), pack);
      await db2.put('manualSections', { id: 'manual-test', title: 'Test section', body: 'Original text.', sortOrder: 1, source: 'manual-pack', createdAt: `${TODAY}T12:00:00`, updatedAt: `${TODAY}T12:00:00` });
      const data = JSON.parse(JSON.stringify(await buildExport(db2)));
      const preview = await previewImport(db, data, 'merge');
      assert.equal(preview.standardTasks.updated, 0, 'the preview does not count untouched copies as updates');
      await importBackup(db, data, 'merge');
      assert.equal((await db.get('standardTasks', 'bss-test-back')).name, 'Back (edited)');
      assert.equal((await db.get('manualSections', 'manual-test')).body, 'Edited text.');
      // An edit made on the other device still comes across.
      setNow(`${TODAY}T13:00:00`);
      await createRepo(db2).saveStandardTask({ id: 'bss-test-back', name: 'Back (device 2)', description: 'Edited on device 2.' });
      await importBackup(db, JSON.parse(JSON.stringify(await buildExport(db2))), 'merge');
      assert.equal((await db.get('standardTasks', 'bss-test-back')).name, 'Back (device 2)', 'a newer real edit wins');
    } finally {
      db2.close();
      await deleteDatabase(name2);
    }
  }));

  test('an edit made before another device was set up still reaches that device in a merge', () => withWorld(async ({ db, raw }) => {
    const pack = { format: BLUE_STAR_FORMAT, version: 'test-1', standardTasks: [{ id: 'bss-test-back', name: 'Back', description: 'Dog backs up.' }] };
    // This device: set up at 08:00, edited at 09:00.
    setNow(`${TODAY}T08:00:00`);
    await ensureBlueStarContent(raw, pack);
    await db.put('manualSections', { id: 'manual-test', title: 'Test section', body: 'Original text.', sortOrder: 1, source: 'manual-pack', createdAt: `${TODAY}T08:00:00`, updatedAt: `${TODAY}T08:00:00` });
    setNow(`${TODAY}T09:00:00`);
    await raw.saveStandardTask({ id: 'bss-test-back', name: 'Back (edited)', description: 'Dog backs up three steps.' });
    await raw.saveManualSection({ id: 'manual-test', title: 'Test section', body: 'Edited text.' });
    const data = JSON.parse(JSON.stringify(await buildExport(db)));
    // A tablet set up later, at 12:00, with untouched copies.
    const name2 = `sdc-auth-test-seed2-${Date.now()}-${++counter}`;
    const db2 = await openDatabase(name2);
    try {
      setNow(`${TODAY}T12:00:00`);
      await ensureBlueStarContent(createRepo(db2), pack);
      await db2.put('manualSections', { id: 'manual-test', title: 'Test section', body: 'Original text.', sortOrder: 1, source: 'manual-pack', createdAt: `${TODAY}T12:00:00`, updatedAt: `${TODAY}T12:00:00` });
      const preview = await previewImport(db2, data, 'merge');
      assert.equal(preview.standardTasks.updated, 1, 'the preview counts the edit');
      assert.equal(preview.manualSections.updated, 1);
      await importBackup(db2, data, 'merge');
      assert.equal((await db2.get('standardTasks', 'bss-test-back')).name, 'Back (edited)');
      assert.equal((await db2.get('manualSections', 'manual-test')).body, 'Edited text.');
    } finally {
      db2.close();
      await deleteDatabase(name2);
    }
  }));

  test("merging settings: a new or wiped device takes the backup's settings; a set-up device keeps its own", () => {
    const fresh = { id: 'app', activeDogId: null, textSize: 'normal', theme: 'system', firstDayOfWeek: 0, hour12: true, showSampleContent: true, lastExportAt: null, seedVersionApplied: 'seed-2', blueStarContentApplied: 'bs-1', manualNotice: null };
    const backup = { id: 'app', activeDogId: 'dog-1', textSize: 'large', theme: 'dark', firstDayOfWeek: 1, hour12: false, showSampleContent: false, lastExportAt: '2026-11-01T10:00:00', seedVersionApplied: 'seed-1', blueStarContentApplied: null, manualNotice: 'Test notice.' };
    const a = mergeSettings(fresh, backup);
    assert.equal(a.textSize, 'large');
    assert.equal(a.activeDogId, 'dog-1');
    assert.equal(a.manualNotice, 'Test notice.');
    assert.equal(a.seedVersionApplied, 'seed-2', "this device's built-in content flags are kept");
    assert.equal(a.blueStarContentApplied, 'bs-1');
    const mine = { ...fresh, textSize: 'xlarge', activeDogId: 'dog-2' };
    const b = mergeSettings(mine, backup);
    assert.equal(b.textSize, 'xlarge', 'settings chosen here are kept');
    assert.equal(b.activeDogId, 'dog-2');
    assert.equal(b.theme, 'system');
    assert.equal(b.manualNotice, 'Test notice.', "but the manual's notice is filled in");
    assert.equal(mergeSettings({ ...mine, manualNotice: 'Test notice.', lastExportAt: '2026-11-02T10:00:00' }, backup), null, 'nothing to change');
  });

  test("merging settings: a backup's text slider never replaces the text size a set-up device chose", () => {
    const backup = { id: 'app', activeDogId: 'dog-1', textSize: 'xsmall', textScale: 5, theme: 'dark' };
    // Picked Extra large here (the slider is off), on this version or on one without the slider.
    for (const mine of [{ id: 'app', activeDogId: 'dog-2', textSize: 'xlarge', textScale: null }, { id: 'app', activeDogId: 'dog-2', textSize: 'xlarge' }]) {
      const merged = mergeSettings(mine, backup) || mine;
      assert.equal(merged.textSize, 'xlarge');
      assert.equal(merged.textScale ?? null, null, 'the slider stays off');
    }
    const fresh = { id: 'app', activeDogId: null, textSize: 'normal', textScale: null, theme: 'system', firstDayOfWeek: 0, hour12: true, showSampleContent: true, lastExportAt: null, manualNotice: null };
    const a = mergeSettings(fresh, backup);
    assert.equal(a.textSize, 'xsmall', 'a new device takes the backup\'s size');
    assert.equal(a.textScale, 5, 'slider included');
  });

  test("a merge into a new device brings over the backup's settings, such as the manual's notice", () => withWorld(async ({ db }) => {
    const cur = (await db.get('settings', 'app')) || { id: 'app' };
    await db.put('settings', { ...cur, manualNotice: 'Test notice.', textSize: 'large' });
    const data = JSON.parse(JSON.stringify(await buildExport(db)));
    const name2 = `sdc-auth-test-settings2-${Date.now()}-${++counter}`;
    const db2 = await openDatabase(name2);
    try {
      // The new device already has a settings record of its own, from adding
      // its built-in content.
      const pack = { format: BLUE_STAR_FORMAT, version: 'test-1', standardTasks: [{ id: 'bss-test-back', name: 'Back', description: 'Dog backs up.' }] };
      await ensureBlueStarContent(createRepo(db2), pack);
      assert.ok(await db2.get('settings', 'app'), 'the new device has settings of its own');
      const preview = await previewImport(db2, data, 'merge');
      assert.equal(preview.settings.updated, 1, 'the preview counts the settings');
      await importBackup(db2, data, 'merge');
      const s = await db2.get('settings', 'app');
      assert.equal(s.manualNotice, 'Test notice.');
      assert.equal(s.textSize, 'large');
      assert.equal(s.blueStarContentApplied, 'test-1', "the device's own built-in content flag is kept");
    } finally {
      db2.close();
      await deleteDatabase(name2);
    }
  }));

  test('moving a one-off task moves its feedback, so feedback links still open it', () => withWorld(async ({ raw, dog, a }) => {
    const task = await raw.createTask(dog.id, taskInput({ title: 'Vet visit', category: 'appointment', assigneeId: a.id }));
    await raw.addFeedback({ taskId: task.id, occurrenceDate: TODAY, studentId: a.id, authorId: a.id, authorRole: 'student', body: 'Bring the records?' });
    const tomorrow = addDays(TODAY, 1);
    await raw.reschedule(task.id, TODAY, tomorrow, null);
    let fb = await raw.listFeedbackForTask(task.id);
    assert.equal(fb[0].occurrenceDate, tomorrow, 'reschedule');
    assert.equal(fb[0].body, 'Bring the records?');
    const later = addDays(TODAY, 3);
    await raw.editOccurrence(task.id, tomorrow, 'one', { startDate: later });
    fb = await raw.listFeedbackForTask(task.id);
    assert.equal(fb[0].occurrenceDate, later, 'editing the date');
    // Turned into a weekly task that starts on another day: the feedback goes
    // to the first day of the new schedule.
    const weekly = { frequency: 'weekly', interval: 1, weekdays: [3], endDate: null }; // Wednesdays
    const updated = await raw.updateTask(task.id, { startDate: addDays(TODAY, 4), recurrence: weekly });
    fb = await raw.listFeedbackForTask(task.id);
    assert.ok(isOccurrence(updated, fb[0].occurrenceDate), `feedback on ${fb[0].occurrenceDate}, a day of the new schedule`);
  }));

  test('a one-off task marked done keeps its date until it is unmarked', () => withWorld(async ({ raw, dog }) => {
    const task = await raw.createTask(dog.id, taskInput({ title: 'Bath', category: 'grooming' }));
    await raw.setStatus(task.id, TODAY, 'completed');
    const e = await assert.rejects(() => raw.editOccurrence(task.id, TODAY, 'one', { startDate: addDays(TODAY, 2) }));
    assert.match(e.errors.startDate, /not done/);
    assert.equal((await raw.getTask(task.id)).startDate, TODAY, 'nothing changed');
    await raw.updateTask(task.id, { title: 'Bath and brush' });
    assert.equal((await raw.getTask(task.id)).title, 'Bath and brush', 'other changes are still fine');
    await raw.clearStatus(task.id, TODAY);
    await raw.editOccurrence(task.id, TODAY, 'one', { startDate: addDays(TODAY, 2) });
    assert.equal((await raw.getTask(task.id)).startDate, addDays(TODAY, 2));
  }));

  test("loading the manual file keeps its disclaimer to show with the sections", () => withWorld(async ({ repo, as }) => {
    await as('teacher');
    await repo.importManualPack({ format: 'sdc-manual-pack', notice: '  Disclaimer:  test notice.\n Not real. ', sections: [{ id: 'a', title: 'A', body: 'B' }] });
    assert.equal((await repo.getSettings()).manualNotice, 'Disclaimer: test notice. Not real.');
  }));

  const manualPack = (ids) => ({ format: 'sdc-manual-pack', sections: ids.map((id) => ({ id, title: `Section ${id.toUpperCase()}`, body: `Text of ${id}.` })) });
  const manualOrder = async (repo) => (await repo.listManualSections()).map((s) => s.id);
  const assertNumbered = async (repo) => {
    const orders = (await repo.listManualSections()).map((s) => s.sortOrder);
    assert.deepEqual(orders, orders.map((_, i) => i + 1), 'numbered 1..n with no repeats');
  };

  test('loading the manual file again puts a deleted section back in its place', () => withWorld(async ({ repo, as }) => {
    await as('teacher');
    await repo.importManualPack(manualPack(['a', 'b', 'c', 'd', 'e']));
    await repo.deleteManualSection('manual-c');
    const res = await repo.importManualPack(manualPack(['a', 'b', 'c', 'd', 'e']));
    assert.deepEqual(res, { added: 1, skipped: 4 });
    assert.deepEqual(await manualOrder(repo), ['manual-a', 'manual-b', 'manual-c', 'manual-d', 'manual-e']);
    await assertNumbered(repo);
    // The first section has no section before it, so it goes back first.
    await repo.deleteManualSection('manual-a');
    await repo.importManualPack(manualPack(['a', 'b', 'c', 'd', 'e']));
    assert.deepEqual(await manualOrder(repo), ['manual-a', 'manual-b', 'manual-c', 'manual-d', 'manual-e']);
    await assertNumbered(repo);
  }));

  test('a section new in a later manual file goes right after the section before it', () => withWorld(async ({ repo, as }) => {
    await as('teacher');
    await repo.importManualPack(manualPack(['a', 'b', 'd']));
    const res = await repo.importManualPack(manualPack(['a', 'b', 'c', 'd', 'e']));
    assert.equal(res.added, 2);
    assert.deepEqual(await manualOrder(repo), ['manual-a', 'manual-b', 'manual-c', 'manual-d', 'manual-e']);
    await assertNumbered(repo);
  }));

  test("loading the manual file again keeps a teacher's own sections and edits where they are", () => withWorld(async ({ repo, raw, as }) => {
    await as('teacher');
    await repo.importManualPack(manualPack(['a', 'b', 'c', 'd']));
    const mine = await repo.saveManualSection({ title: 'Our yard rules', body: 'Our own text.' });
    assert.equal(mine.sortOrder, 5, 'a new section goes last');
    await repo.moveManualSection(mine.id, -1);
    await repo.moveManualSection(mine.id, -1);
    await repo.saveManualSection({ id: 'manual-d', title: 'Section D', body: 'Edited by the teacher.' });
    assert.deepEqual(await manualOrder(repo), ['manual-a', 'manual-b', mine.id, 'manual-c', 'manual-d']);
    await repo.deleteManualSection('manual-b');
    await repo.deleteManualSection('manual-c');
    await repo.importManualPack(manualPack(['a', 'b', 'c', 'd']));
    assert.deepEqual(await manualOrder(repo), ['manual-a', 'manual-b', 'manual-c', mine.id, 'manual-d'],
      'B goes back after A and C after B; the teacher\'s section stays after A and before D');
    await assertNumbered(repo);
    const all = await repo.listManualSections();
    assert.equal(all.length, 5, 'nothing deleted');
    assert.equal((await raw.getManualSection(mine.id)).body, 'Our own text.');
    assert.equal((await raw.getManualSection(mine.id)).source, 'custom');
    assert.equal((await raw.getManualSection('manual-d')).body, 'Edited by the teacher.', "the teacher's edit is kept");
  }));

  test('a list numbered twice by an older version is numbered 1..n again, in the same order', () => withWorld(async ({ repo, db, as }) => {
    await as('teacher');
    const ts = `${TODAY}T08:00:00`;
    // An older version put a restored section last, with the same number as
    // the last one. The title breaks the tie.
    for (const [id, title, sortOrder] of [['manual-a', 'Alpha', 1], ['manual-c', 'Charlie', 2], ['manual-b', 'Bravo', 3], ['manual-d', 'Delta', 3]]) {
      await db.put('manualSections', { id, title, body: `Text of ${title}.`, sortOrder, source: 'manual-pack', createdAt: ts, updatedAt: ts });
    }
    const before = await manualOrder(repo);
    const res = await repo.importManualPack({ format: 'sdc-manual-pack', sections: [{ id: 'a', title: 'Alpha', body: 'x' }, { id: 'b', title: 'Bravo', body: 'x' }] });
    assert.equal(res.added, 0);
    assert.deepEqual(await manualOrder(repo), before, 'the order on screen does not change');
    await assertNumbered(repo);
    assert.equal((await repo.getManualSection('manual-b')).body, 'Text of Bravo.', 'stored text is kept');
  }));

  test("a teacher's new section goes after the last one, even after a delete", () => withWorld(async ({ repo, as }) => {
    await as('teacher');
    await repo.importManualPack(manualPack(['a', 'b', 'c']));
    await repo.deleteManualSection('manual-a');
    const mine = await repo.saveManualSection({ title: 'Our yard rules', body: 'Our own text.' });
    assert.equal(mine.sortOrder, 4, 'not the count, which would repeat C\'s number');
    assert.deepEqual(await manualOrder(repo), ['manual-b', 'manual-c', mine.id]);
  }));
});
