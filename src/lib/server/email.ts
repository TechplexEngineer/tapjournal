import { env } from 'cloudflare:workers';
import { dev } from '$app/env';

/** Sends a one-link email through Brevo. `intro` and `url` must not contain user-supplied text. */
export async function sendEmail(to: string, subject: string, intro: string, url: string): Promise<void> {
	// Don't send real email from `npm run dev`; print the link to click instead.
	if (dev) return console.log(`\n[email] ${subject} → ${to}\n${url}\n`);

	const footer = "If you didn't ask for this, you can ignore this email.";
	const href = url.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
	const res = await fetch('https://api.brevo.com/v3/smtp/email', {
		method: 'POST',
		headers: { 'api-key': env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
		body: JSON.stringify({
			sender: { email: env.EMAIL_FROM, name: 'Tap Journal' },
			to: [{ email: to }],
			subject,
			textContent: `${intro}\n\n${url}\n\n${footer}`,
			htmlContent: `<p>${intro}</p><p><a href="${href}">${subject}</a></p><p style="color:#64748b">${footer}</p>`
		}),
		signal: AbortSignal.timeout(10_000)
	});
	if (!res.ok) {
		// Brevo explains the reason (bad key, unverified sender, …) in the body.
		console.error('Sending email failed', res.status, await res.text());
		throw new Error(`Brevo responded with ${res.status}`);
	}
	await res.body?.cancel();
}
