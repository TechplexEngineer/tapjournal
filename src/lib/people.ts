import type { Share } from './types.ts';

const COLORS = ['#1d4ed8', '#7e22ce', '#be185d', '#0f766e', '#b45309', '#334155', '#b91c1c', '#15803d'];

/** A colour that stays with a person for as long as the group is shared. */
export function personColor(share: Share, id: string): string {
	const i = share.people.findIndex((p) => p.id === id);
	return i < 0 ? '#64748b' : COLORS[i % COLORS.length];
}
