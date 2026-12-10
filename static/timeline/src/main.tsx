import { view } from '@forge/bridge';
import { createRoot } from 'react-dom/client';
import { Timeline, TopicConfig } from './Timeline';

view.theme.enable().catch(() => {});

// One resource serves the macro and its config modal: Confluence says which via macro.isConfiguring.
const root = createRoot(document.getElementById('root')!);
view
  .getContext()
  .then((c: any) => {
    const topic = typeof c?.extension?.config?.topic === 'string' ? c.extension.config.topic : '';
    root.render(c?.extension?.macro?.isConfiguring ? <TopicConfig initial={topic} /> : <Timeline topic={topic} />);
  })
  .catch(() => root.render(<Timeline topic="" />));
