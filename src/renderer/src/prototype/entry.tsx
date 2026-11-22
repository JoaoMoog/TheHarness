import '../styles/app.css';
import { createRoot } from 'react-dom/client';
import { createSampleApi } from '@shared/sample/api';
import { App } from '../App';

// The shareable prototype page: same screens, made-up data, fonts from the page itself.
createRoot(document.getElementById('root')!).render(<App api={createSampleApi()} />);
