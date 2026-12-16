import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { getMeta, hasData, initDb, seedLocal, setMe } from './lib/db.ts';
import { DEMO } from './demo.ts';
import { startSync } from './lib/sync.ts';
import { registerServiceWorker } from './sw-register.ts';
import { initTheme } from './theme.ts';
import './styles.css';

// Access may return to this network-only URL after login. Once our app has
// loaded, restore the normal offline-capable address for future relaunches.
const appUrl = new URL(location.href);
if (appUrl.searchParams.has('sign-in')) {
  appUrl.searchParams.delete('sign-in');
  history.replaceState(null, '', appUrl.pathname + appUrl.search + appUrl.hash);
}

initTheme();
registerServiceWorker();

initDb().then(async () => {
  if (DEMO) {
    // Load the sample list into this browser the first time the demo opens.
    if (!hasData()) {
      const { buildSeedDocs } = await import('../seed/build.ts');
      await seedLocal(buildSeedDocs());
    }
    if (!getMeta().me) setMe('Guest');
  }
  startSync();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
