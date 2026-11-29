import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if (typeof document !== 'undefined') {
  const TITLE = '게임 개발 기획 노트';
  document.title = TITLE;
  
  const applyTitleToDOM = () => {
    let titleEl = document.querySelector('title');
    if (titleEl) {
      titleEl.textContent = TITLE;
    } else {
      titleEl = document.createElement('title');
      titleEl.textContent = TITLE;
      document.head.appendChild(titleEl);
    }
  };

  applyTitleToDOM();

  try {
    Object.defineProperty(document, 'title', {
      get: () => TITLE,
      set: () => {},
      configurable: true,
    });
  } catch {}
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
