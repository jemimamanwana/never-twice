import { view } from '@forge/bridge';
import { createRoot } from 'react-dom/client';
import { App } from './App';

// Pull in the host's light/dark theme so design tokens resolve to the right colours.
view.theme.enable().catch(() => {});
createRoot(document.getElementById('root')!).render(<App />);
