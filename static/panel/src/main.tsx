import { view } from '@forge/bridge';
import { createRoot } from 'react-dom/client';
import { Panel } from './Panel';
import './panel.css';

// Pull in the host's light/dark theme so design tokens resolve to the right colours.
view.theme.enable().catch(() => {});
createRoot(document.getElementById('root')!).render(<Panel />);
