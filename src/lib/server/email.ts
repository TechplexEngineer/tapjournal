import { env } from 'cloudflare:workers';
import { dev } from '$app/env';

/** Sends a one-link email. `intro` and `url` must not contain user-supplied text. */
export async function sendEmail(to: string, subject: string, intro: string, url: string): Promise<void> {
	// Local sending is simulated, so print the link to click.
	if (dev) console.log(`\n[email] ${subject} → ${to}\n${url}\n`);
	const footer = "If you didn't ask for this, you can ignore this email.";
	try {
		await env.EMAIL.send({
			from: { email: env.EMAIL_FROM, name: 'Tap Journal' },
			to,
			subject,
			text: `${intro}\n\n${url}\n\n${footer}`,
			html: `<p>${intro}</p><p><a href="${url.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}">${subject}</a></p><p style="color:#64748b">${footer}</p>`
		});
	} catch (err) {
		console.error('Sending email failed', err);
		throw err;
	}
}
