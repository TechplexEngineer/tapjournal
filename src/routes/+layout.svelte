<script lang="ts">
	import 'bootstrap/dist/css/bootstrap.min.css';
	import 'bootstrap-icons/font/bootstrap-icons.min.css';
	import '../app.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { auth } from '#lib/auth.svelte.ts';
	import SignIn from '#lib/components/SignIn.svelte';
	import { store } from '#lib/store.svelte.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	const tabs = [
		{ href: '/', icon: 'grid', label: 'Home' },
		{ href: '/records', icon: 'calendar-event', label: 'Records' },
		{ href: '/stats', icon: 'bar-chart', label: 'Stats' },
		{ href: '/settings', icon: 'gear', label: 'Settings' }
	] as const;

	// Opened from an emailed link, so it has to work while signed out.
	const standalone = $derived(page.url.pathname === '/reset-password');

	onMount(() => {
		store.init();
		void auth.init();
	});
</script>

{#if standalone}
	<main class="app-main container-fluid">
		{@render children()}
	</main>
{:else if auth.ready && !auth.user}
	<main class="app-main container-fluid">
		<SignIn />
	</main>
{:else if store.loaded}
	<main class="app-main container-fluid">
		{@render children()}
	</main>

	<nav class="tabbar" aria-label="Main">
		{#each tabs as tab (tab.href)}
			{@const active = page.url.pathname === tab.href}
			<a href={tab.href} class="tabbar-item" class:active aria-current={active ? 'page' : undefined}>
				<i class="bi bi-{tab.icon}{active ? '-fill' : ''}"></i>
				<span>{tab.label}</span>
			</a>
		{/each}
	</nav>
{/if}
