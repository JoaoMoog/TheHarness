import '../styles/app.css';
import { createRoot } from 'react-dom/client';
import { createSampleApi } from '@shared/adapters/sample/api';
import { App } from '../App';

// A página do protótipo que dá para compartilhar: as mesmas telas, dados de exemplo, fontes da própria página.
createRoot(document.getElementById('root')!).render(<App api={createSampleApi({ appVersion: __APP_VERSION__ })} />);
