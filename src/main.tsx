import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Register TIKAMA Service Worker cleanly for PWA installability & push support
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .catch(() => {
        // Ignore in sandboxed/unsupported preview contexts
      });
  });
}

createRoot(document.getElementById('root')!).render(<App />);
