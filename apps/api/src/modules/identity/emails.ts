import type { EmailMessage } from '../../lib/mailer.ts';

const PRODUCT = 'E-Learning & Training Performance Analytics';

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function render(
  to: string,
  subject: string,
  paragraphs: string[],
  link: string,
  action: string,
): EmailMessage {
  const text = [
    ...paragraphs.slice(0, 1),
    '',
    ...paragraphs.slice(1),
    '',
    link,
    '',
    'If you were not expecting this email, you can ignore it.',
  ].join('\n');
  const html = `<!doctype html><html lang="en"><body style="font-family:Arial,sans-serif;color:#1b1a17;line-height:1.5">
${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('\n')}
<p><a href="${escapeHtml(link)}" style="color:#0d5c5a">${escapeHtml(action)}</a></p>
<p style="color:#66625a;font-size:14px">If the button does not work, copy this address into your browser:<br>${escapeHtml(link)}</p>
<p style="color:#66625a;font-size:14px">If you were not expecting this email, you can ignore it.</p>
</body></html>`;
  return { to, subject, text, html };
}

export function invitationEmail(to: string, name: string, link: string): EmailMessage {
  return render(
    to,
    `Your ${PRODUCT} account`,
    [
      `Hello ${name},`,
      `An administrator has created an account for you on ${PRODUCT}.`,
      'Set your password using the link below. The link can be used once and expires in 72 hours.',
    ],
    link,
    'Set your password',
  );
}

export function passwordResetEmail(to: string, name: string, link: string): EmailMessage {
  return render(
    to,
    `Reset your ${PRODUCT} password`,
    [
      `Hello ${name},`,
      'We received a request to reset your password.',
      'Choose a new password using the link below. The link can be used once and expires in 1 hour.',
    ],
    link,
    'Reset your password',
  );
}

/** An email whose point is a code: the code in large type, no link to click. */
function renderCode(to: string, subject: string, paragraphs: string[], code: string): EmailMessage {
  const text = [
    ...paragraphs,
    '',
    `Your code: ${code}`,
    '',
    'It works once and expires in 15 minutes. Never share it with anyone.',
    'If you were not expecting this email, you can ignore it.',
  ].join('\n');
  const html = `<!doctype html><html lang="en"><body style="font-family:Arial,sans-serif;color:#1b1a17;line-height:1.5">
${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('\n')}
<p style="font-size:28px;font-weight:bold;letter-spacing:6px;font-family:Consolas,monospace">${escapeHtml(code)}</p>
<p>It works once and expires in 15 minutes. Never share it with anyone.</p>
<p style="color:#66625a;font-size:14px">If you were not expecting this email, you can ignore it.</p>
</body></html>`;
  return { to, subject, text, html };
}

export function signUpCodeEmail(to: string, code: string): EmailMessage {
  return renderCode(
    to,
    `Your ${PRODUCT} sign-up code`,
    ['Hello,', `Enter this code on the sign-up page to create your ${PRODUCT} account.`],
    code,
  );
}

export function resetCodeEmail(to: string, name: string, code: string): EmailMessage {
  return renderCode(
    to,
    `Your ${PRODUCT} password reset code`,
    [`Hello ${name},`, 'Enter this code on the password reset page, with your new password.'],
    code,
  );
}

export function accountExistsEmail(to: string, name: string, resetLink: string): EmailMessage {
  return render(
    to,
    `You already have a ${PRODUCT} account`,
    [
      `Hello ${name},`,
      'Someone asked to sign up with this email address, but it already has an account.',
      'Sign in with your password. If you have forgotten it, reset it using the link below.',
    ],
    resetLink,
    'Reset your password',
  );
}

export function batchAddedEmail(
  to: string,
  name: string,
  batch: string,
  course: string,
  link: string,
): EmailMessage {
  return render(
    to,
    `You have been added to ${batch}`,
    [
      `Hello ${name},`,
      `An administrator added you to the batch "${batch}" for the course "${course}".`,
      'Open the course using the link below.',
    ],
    link,
    'Open the course',
  );
}
