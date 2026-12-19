import { view } from '@forge/bridge';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { Hq } from './Hq';
import { Desk } from './Desk';

// Pull in the host's light/dark theme so design tokens resolve to the right colours.
view.theme.enable().catch(() => {});

// One resource serves three modules: the global page (HQ), the admin page (settings, rescan) and the
// Incident Desk dashboard gadget.
const root = createRoot(document.getElementById('root')!);
view
  .getContext()
  .then((c) => root.render(c?.moduleKey === 'precedent-hq' ? <Hq /> : c?.moduleKey === 'incident-desk' ? <Desk /> : <App />))
  .catch(() => root.render(<App />));
