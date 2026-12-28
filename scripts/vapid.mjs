// Prints a key pair for push notifications, in the form the VAPID_KEYS secret expects.
const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
const pub = Buffer.from(await crypto.subtle.exportKey('raw', publicKey)).toString('base64url');
console.log(`${pub}.${(await crypto.subtle.exportKey('jwk', privateKey)).d}`);
