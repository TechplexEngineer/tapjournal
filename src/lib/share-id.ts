/**
 * Ids are only unique within one person's journal. Buttons and records that belong
 * to someone else's shared group are given to members as `<share id>~<id>`, so they
 * can't clash with the member's own and the server knows whose journal to change.
 */
const SEP = '~';

/** The share an id was received through, or null for something in the user's own journal. */
export function shareOf(id: string): string | null {
	const i = id.indexOf(SEP);
	return i < 0 ? null : id.slice(0, i);
}

export const rawId = (id: string) => id.slice(id.indexOf(SEP) + 1);

export const scopeId = (share: string | null, id: string) => (share ? share + SEP + id : id);
