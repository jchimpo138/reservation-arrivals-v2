const project = process.env['GCLOUD_PROJECT'];

/**
 * The only websites whose pages may call the functions: our own, at both addresses that Firebase
 * Hosting gives it. Browsers enforce this, so it is no replacement for checking who is signed in. The
 * emulators allow every website.
 */
export const SITE_ORIGINS = [`https://${project}.web.app`, `https://${project}.firebaseapp.com`];
