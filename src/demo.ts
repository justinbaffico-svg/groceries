// The public demo build (`npm run build:demo`) runs with no server. It loads the
// sample data into this browser, keeps every edit on this device, and hides
// server-only features like notifications.

export const DEMO = import.meta.env.VITE_DEMO === '1';

export const REPO_URL = 'https://github.com/justinbaffico-svg/groceries';
