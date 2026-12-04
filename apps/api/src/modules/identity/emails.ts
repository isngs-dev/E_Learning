import type { EmailMessage } from '../../lib/mailer.ts';

const PRODUCT = 'E-Learning & Training Performance Analytics';

function escapeHtml(text: string): string {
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
