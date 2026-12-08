// @ts-check
// Demo accounts for trying the app, from Blue Star's notes. A device with no
// accounts gets them the first time it opens, so a new tablet can be tried
// straight away:
//
//   Teacher: Joe Blue,    sign-in name "joe blue" (joeblue), password 124356
//   Student: Jessia Blue, sign-in name "jessia blue" (jessiablue), PIN 8569
//
// Jessia's PIN works once, like any PIN a teacher hands out: the first sign-in
// asks her to choose a password. Joe can give her a new PIN on the Students
// page. Both accounts are marked "Demo" there. Their sign-in details are
// public, so they turn off by themselves the first time a teacher's own
// account signs in with its password (accounts.turnOffDemoAccounts); a
// teacher can turn them back on under Students.

export const DEMO_TEACHER = { role: 'teacher', name: 'Joe Blue', username: 'joeblue', password: '124356' };
export const DEMO_STUDENT = { role: 'student', name: 'Jessia Blue', username: 'jessiablue', pin: '8569' };

/**
 * Adds the demo accounts when the device has no accounts at all.
 * @param {import('./accounts.js').Accounts} accounts
 * @returns {Promise<boolean>} true when they were added
 */
export async function seedDemoAccounts(accounts) {
  if ((await accounts.countUsers()) > 0) return false;
  const { user: teacher } = await accounts.createUser(DEMO_TEACHER, { secret: 'password', demo: true });
  await accounts.createUser(DEMO_STUDENT, { secret: 'pin', demo: true, createdBy: teacher.id });
  return true;
}
