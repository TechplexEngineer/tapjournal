<script lang="ts">
	import { page } from '$app/state';
	import { PASSWORD_MIN } from '#lib/auth-shared.ts';
	import { authClient, errorText } from '#lib/auth.svelte.ts';

	const token = page.url.searchParams.get('token');

	let password = $state('');
	let busy = $state(false);
	let done = $state(false);
	let error = $state<string | null>(null);

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = null;
		try {
			const res = await authClient.resetPassword({ newPassword: password, token: token! });
			if (res.error) error = errorText(res.error);
			else done = true;
		} catch {
			error = errorText({});
		} finally {
			busy = false;
		}
	}
</script>

<div class="auth-card">
	<h1 class="page-title text-center mb-4">Choose a new password</h1>
	{#if done}
		<div class="alert alert-success rounded-4">Password saved. You've been signed out everywhere, so sign in with it now.</div>
		<a class="btn btn-dark btn-lg w-100 rounded-pill" href="/">Sign in</a>
	{:else if !token}
		<div class="alert alert-danger rounded-4">That link has expired or was already used.</div>
		<a class="btn btn-dark btn-lg w-100 rounded-pill" href="/">Back to Tap Journal</a>
	{:else}
		{#if error}<div class="alert alert-danger rounded-4" role="alert">{error}</div>{/if}
		<form onsubmit={submit}>
			<label class="form-label" for="password">New password</label>
			<input
				bind:value={password}
				id="password"
				type="password"
				class="form-control form-control-lg"
				autocomplete="new-password"
				minlength={PASSWORD_MIN}
				aria-describedby="password-help"
				required
			/>
			<div id="password-help" class="form-text">At least {PASSWORD_MIN} characters.</div>
			<button class="btn btn-dark btn-lg w-100 rounded-pill mt-3" disabled={busy}>Save password</button>
		</form>
	{/if}
</div>
