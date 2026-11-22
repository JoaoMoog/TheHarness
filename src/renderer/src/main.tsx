import '@fontsource-variable/inter';
import '@fontsource-variable/overpass';
import '@fontsource-variable/overpass-mono';
import './styles/app.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createSampleApi } from '@shared/sample/api';
import { App } from './App';

// Until the engine exists, the window shows the same made-up data as the prototype.
const api = createSampleApi();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App api={api} />
  </StrictMode>,
);
