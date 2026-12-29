<script lang="ts">
	import { onMount } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { PASSWORD_MIN } from '#lib/auth-shared.ts';
	import { auth, authClient, errorText } from '#lib/auth.svelte.ts';

	type Mode = 'signin' | 'signup' | 'forgot';
	type Result = { error: Parameters<typeof errorText>[0] | null };

	let mode = $state<Mode>('signin');
	let email = $state('');
	let password = $state('');
	let busy = $state(false);
	let error = $state<string | null>(null);
	let notice = $state<string | null>(null);

	/** Emailed links come back to the page they were asked for from, such as an invite. */
	const callbackURL = $derived(page.url.pathname);

	const titles: Record<Mode, string> = { signin: 'Sign in', signup: 'Create account', forgot: 'Reset password' };
	const passkeys = typeof PublicKeyCredential !== 'undefined';

	onMount(() => {
		// Emailed links come back here with ?error= when they are used up or expired.
		if (!page.url.searchParams.has('error')) return;
		error = 'That link has expired or was already used. Request a new one below.';
		// Runs after the router has started, which replaceState requires.
		setTimeout(() => replaceState(page.url.pathname, page.state));
	});

	function show(next: Mode) {
		mode = next;
		error = notice = null;
	}

	/** Runs a request; on success shows `sent`, or signs in when there is nothing to wait for. */
	async function run(request: () => Promise<Result>, sent?: string) {
		busy = true;
		error = notice = null;
		try {
			const { error: failure } = await request();
			if (failure?.code === 'EMAIL_NOT_VERIFIED') notice = `Confirm your email first. We sent a new link to ${email}.`;
			else if (failure) error = errorText(failure);
			else if (sent) notice = sent;
			else await auth.refresh();
		} catch {
			error = errorText({});
		} finally {
			busy = false;
		}
	}

	function submit(e: SubmitEvent) {
		e.preventDefault();
		if (mode === 'signin') return run(() => authClient.signIn.email({ email, password, callbackURL }));
		if (mode === 'signup') {
			return run(
				() => authClient.signUp.email({ name: email, email, password, callbackURL }),
				`Check ${email} for a link to finish signing up.`
			);
		}
		return run(
			() => authClient.requestPasswordReset({ email, redirectTo: '/reset-password' }),
			`If ${email} has an account, a reset link is on its way.`
		);
	}

	let emailInput: HTMLInputElement;

	function sendMagicLink() {
		// Only the email matters here, so don't make the browser ask for a password.
		if (!emailInput.reportValidity()) return;
		return run(
			() => authClient.signIn.magicLink({ email, callbackURL, errorCallbackURL: callbackURL }),
			`Check ${email} for a sign-in link. It expires in 15 minutes.`
		);
	}
</script>

<div class="auth-card">
	<div class="text-center mb-4">
		<img src="/icon.svg" alt="" width="64" height="64" class="mb-3 rounded-4" />
		<h1 class="page-title">{titles[mode]}</h1>
		<div class="text-secondary">
			{callbackURL.startsWith('/join/') ? "You've been invited to a shared group" : 'Tap Journal'}
		</div>
	</div>

	<div aria-live="polite">
		{#if error}<div class="alert alert-danger rounded-4" role="alert">{error}</div>{/if}
		{#if notice}<div class="alert alert-success rounded-4">{notice}</div>{/if}
	</div>

	<form onsubmit={submit}>
		<label class="form-label" for="email">Email</label>
		<input
			bind:this={emailInput}
			bind:value={email}
			id="email"
			type="email"
			class="form-control form-control-lg mb-3"
			autocomplete="username"
			required
		/>

		{#if mode !== 'forgot'}
			<div class="d-flex justify-content-between align-items-baseline">
				<label class="form-label" for="password">Password</label>
				{#if mode === 'signin'}
					<button type="button" class="btn btn-link btn-sm p-0" onclick={() => show('forgot')}>Forgot password?</button>
				{/if}
			</div>
			<input
				bind:value={password}
				id="password"
				type="password"
				class="form-control form-control-lg"
				autocomplete={mode === 'signup' ? 'new-password' : 'current-password'}
				minlength={mode === 'signup' ? PASSWORD_MIN : undefined}
				aria-describedby={mode === 'signup' ? 'password-help' : undefined}
				required
			/>
			{#if mode === 'signup'}<div id="password-help" class="form-text">At least {PASSWORD_MIN} characters.</div>{/if}
		{/if}

		<button type="submit" class="btn btn-dark btn-lg w-100 rounded-pill mt-3" disabled={busy}>
			{mode === 'forgot' ? 'Email me a reset link' : titles[mode]}
		</button>
	</form>

	{#if mode === 'signin'}
		<div class="text-center text-secondary small my-3">or</div>
		<div class="d-grid gap-2">
			<button class="btn btn-outline-secondary btn-lg rounded-pill" disabled={busy} onclick={sendMagicLink}>
				<i class="bi bi-envelope me-2"></i>Email me a sign-in link
			</button>
			{#if passkeys}
				<button class="btn btn-outline-secondary btn-lg rounded-pill" disabled={busy} onclick={() => run(() => authClient.signIn.passkey())}>
					<i class="bi bi-fingerprint me-2"></i>Use a passkey
				</button>
			{/if}
		</div>
		<p class="text-center mt-4">
			New here? <button class="btn btn-link p-0 align-baseline" onclick={() => show('signup')}>Create an account</button>
		</p>
	{:else}
		<p class="text-center mt-4">
			<button class="btn btn-link p-0 align-baseline" onclick={() => show('signin')}>Back to sign in</button>
		</p>
	{/if}
</div>
