// @ts-check
// Sends "Forgot your password?" codes by email through EmailJS
// (https://www.emailjs.com), which sends mail from a web page with no server
// of our own. A teacher enters three IDs in Settings; see docs/SETUP_GUIDE.md.
// Only the code, the person's name, and their email address are sent.

export const EMAILJS_URL = 'https://api.emailjs.com/api/v1.0/email/send';

/** True when a teacher has filled in all three EmailJS details. @param {any} settings */
export function emailReady(settings) {
  return !!(settings && settings.emailServiceId && settings.emailTemplateId && settings.emailPublicKey);
}

/**
 * Emails a reset code. The EmailJS template can use {{to_email}}, {{to_name}},
 * {{code}}, {{minutes}}, and {{app_name}}.
 * @param {any} settings @param {{to:string, name:string, code:string, minutes:number}} msg
 */
export async function sendResetCode(settings, { to, name, code, minutes }) {
  if (!emailReady(settings)) throw new Error('Email is not set up on this device yet. Ask your teacher to reset your password.');
  let res;
  try {
    res = await fetch(EMAILJS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        service_id: settings.emailServiceId,
        template_id: settings.emailTemplateId,
        user_id: settings.emailPublicKey,
        template_params: { to_email: to, to_name: name, code, minutes: String(minutes), app_name: 'Blue Star' },
      }),
    });
  } catch {
    throw new Error('The email could not be sent. Check that this device is connected to the internet, then try again.');
  }
  if (!res.ok) {
    throw new Error(`The email could not be sent (error ${res.status}). A teacher can check the email details in Settings, or reset your password.`);
  }
}
