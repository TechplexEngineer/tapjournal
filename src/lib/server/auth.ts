import { env, waitUntil } from 'cloudflare:workers';
import { passkey } from '@better-auth/passkey';
import { betterAuth } from 'better-auth';
import { magicLink } from 'better-auth/plugins/magic-link';
import { dev } from '$app/env';
import { PASSWORD_MIN } from '#lib/auth-shared.ts';
import { sendEmail } from './email.ts';

const DAY = 60 * 60 * 24;

/**
 * Built per request because Workers can't share I/O between requests, and so links
 * and passkeys use the host the app was opened on. That host can be trusted:
 * Cloudflare only routes hostnames configured for this Worker to it.
 *
 * Tables are created by `migrations/`; when a change here needs new columns, add a migration.
 */
export function createAuth(origin: string) {
	return betterAuth({
		appName: 'Tap Journal',
		baseURL: origin,
		secret: env.BETTER_AUTH_SECRET,
		database: env.D1_DB,
		telemetry: { enabled: false },
		session: { expiresIn: 60 * DAY, updateAge: DAY },
		// Worker isolates don't share memory, so counters live in D1.
		rateLimit: { enabled: !dev, storage: 'database' },
		advanced: {
			ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
			backgroundTasks: { handler: waitUntil }
		},
		emailAndPassword: {
			enabled: true,
			minPasswordLength: PASSWORD_MIN,
			// Stops someone registering an address they don't own.
			requireEmailVerification: true,
			revokeSessionsOnPasswordReset: true,
			sendResetPassword: ({ user, url }) =>
				sendEmail(user.email, 'Set your Tap Journal password', 'Choose a new password for Tap Journal:', url),
			onExistingUserSignUp: async ({ user }) =>
				sendEmail(
					user.email,
					'You already have a Tap Journal account',
					'Someone tried to sign up with this address, but it already has an account. You can sign in here:',
					origin
				)
		},
		emailVerification: {
			sendOnSignUp: true,
			sendOnSignIn: true,
			autoSignInAfterVerification: true,
			sendVerificationEmail: ({ user, url }) =>
				sendEmail(user.email, 'Confirm your email for Tap Journal', 'Confirm your email address to finish signing up:', url)
		},
		plugins: [
			magicLink({
				expiresIn: 15 * 60,
				storeToken: 'hashed',
				sendMagicLink: ({ email, url }) =>
					sendEmail(email, 'Sign in to Tap Journal', 'Use this link to sign in. It works once and expires in 15 minutes:', url)
			}),
			passkey({ rpName: 'Tap Journal' })
		]
	});
}
