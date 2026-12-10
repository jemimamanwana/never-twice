import { view } from '@forge/bridge';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { Hq } from './Hq';

// Pull in the host's light/dark theme so design tokens resolve to the right colours.
view.theme.enable().catch(() => {});

// One resource serves two modules: the global page (HQ) and the admin page (settings, rescan).
const root = createRoot(document.getElementById('root')!);
view
  .getContext()
  .then((c) => root.render(c?.moduleKey === 'precedent-hq' ? <Hq /> : <App />))
  .catch(() => root.render(<App />));
