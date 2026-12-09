import type { RequestHandler } from 'express';
import { env } from '../config/env.js';
import { Organization } from '../models/Organization.js';

// Public privacy policy for Meta's "Privacy policy URL". It describes what this app actually stores;
// review it before relying on it, and update LAST_UPDATED when you change the wording.
const LAST_UPDATED = '8 December 2026';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function renderPage(business: { name: string; contactEmail: string | null }): string {
  const name = escapeHtml(business.name);
  const email = business.contactEmail ? escapeHtml(business.contactEmail) : null;
  const contact = email
    ? `email us at <a href="mailto:${email}">${email}</a>`
    : 'reply to any of our WhatsApp messages';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Privacy Policy | ${name}</title>
<style>
  body { margin: 0; background: #f8fafc; color: #0f172a; font: 16px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 720px; margin: 0 auto; padding: 48px 20px 64px; }
  h1 { font-size: 28px; margin: 0 0 4px; }
  h2 { font-size: 18px; margin: 32px 0 8px; }
  .updated { color: #64748b; margin: 0 0 24px; }
  ul { padding-left: 20px; }
  li { margin: 4px 0; }
  a { color: #0f766e; }
</style>
</head>
<body>
<main>
  <h1>Privacy Policy</h1>
  <p class="updated">${name} · Last updated ${LAST_UPDATED}</p>

  <p>This policy explains how ${name} ("we", "us") handles your personal information when we send you messages on WhatsApp and when you message us there.</p>

  <h2>What we collect</h2>
  <ul>
    <li>Your mobile number and name, and details you shared with us when you used or enquired about our services.</li>
    <li>Messages you send to our WhatsApp number, including button taps.</li>
    <li>Delivery information about the messages we send you: whether each one was sent, delivered, read or failed.</li>
    <li>Your messaging preference, including whether you asked us to stop sending messages.</li>
  </ul>

  <h2>How we use it</h2>
  <ul>
    <li>To send you messages you agreed to receive, such as service updates and offers.</li>
    <li>To reply to messages you send us.</li>
    <li>To stop messaging you when you ask us to.</li>
    <li>To check that our messages are delivered and to keep our contact lists accurate.</li>
  </ul>
  <p>We do not sell your personal information.</p>

  <h2>Who else handles it</h2>
  <ul>
    <li><strong>WhatsApp (Meta Platforms)</strong> delivers our messages through the WhatsApp Business Platform. See <a href="https://www.whatsapp.com/legal/privacy-policy">WhatsApp's privacy policy</a>.</li>
    <li><strong>Our hosting providers</strong> store the information on our behalf: Render (application hosting) and MongoDB Atlas (database).</li>
  </ul>

  <h2>How long we keep it</h2>
  <ul>
    <li>Message and delivery records are kept while we need them for our records, and deleted when you ask us to.</li>
    <li>Technical logs of WhatsApp notifications are deleted automatically after 14 days.</li>
    <li>If you ask us to stop messaging you, we keep your number on a do-not-message list so that we don't contact you again.</li>
  </ul>

  <h2>Your choices and rights</h2>
  <ul>
    <li>Reply <strong>STOP</strong> to any of our messages to stop receiving them. Reply <strong>START</strong> to receive them again.</li>
    <li>You can block or report our number in WhatsApp at any time.</li>
    <li>To see, correct or delete the information we hold about you, ${contact}.</li>
  </ul>
  <p>You may also have rights under applicable law, including India's Digital Personal Data Protection Act, 2023.</p>

  <h2>Security</h2>
  <p>Your information is stored on access-controlled systems and sent over encrypted connections.</p>

  <h2>Changes to this policy</h2>
  <p>We may update this policy. The date at the top shows when it last changed.</p>

  <h2>Contact</h2>
  <p>For any question about this policy, ${contact}.</p>
</main>
</body>
</html>`;
}

/**
 * /privacy/<slug> is each organization's privacy policy (its Meta app's "Privacy policy URL").
 * Plain /privacy shows the first organization, so links set up before organizations keep working.
 */
export const privacyPage: RequestHandler = async (req, res) => {
  const slug = typeof req.params.slug === 'string' ? req.params.slug : undefined;
  const org = slug
    ? await Organization.findOne({ slug }).select('name businessName contactEmail').lean()
    : await Organization.findOne().sort({ createdAt: 1 }).select('name businessName contactEmail').lean();
  if (slug && !org) {
    res.status(404).type('text/plain').send('Not found');
    return;
  }
  const business = {
    name: org?.businessName || (slug ? org?.name : undefined) || env.business.name || org?.name || 'PromoRelay',
    contactEmail: org?.contactEmail || (slug ? null : env.business.contactEmail),
  };
  res.type('html').setHeader('Cache-Control', 'public, max-age=300').send(renderPage(business));
};
