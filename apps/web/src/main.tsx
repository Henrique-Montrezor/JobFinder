import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AnalysisPage } from './features/analysis/AnalysisPage.js';

function App() {
  return <AnalysisPage />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
