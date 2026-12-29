import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import { readFileSync, writeFileSync } from 'node:fs';
import { defineConfig } from 'vite';

/** The Cloudflare adapter only generates a `fetch` handler; this adds the one for cron triggers. */
function adapterWithCron() {
	const base = adapter();
	return {
		...base,
		async adapt(builder: Parameters<typeof base.adapt>[0]) {
			await base.adapt(builder);
			const file = '.svelte-kit/cloudflare/_worker.js';
			const source = readFileSync(file, 'utf8');
			const patched = source.replace(
				'export default {',
				"import { scheduled } from '../../src/lib/server/reminders.ts';\nexport default {\n\tscheduled,"
			);
			if (patched === source) throw new Error(`Couldn't add the cron handler to ${file}`);
			writeFileSync(file, patched);
		}
	};
}

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapterWithCron()
		})
	]
});
