import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import { TrayPopupView } from './components/TrayPopupView.jsx';
import { TaskbarStripView } from './components/TaskbarStripView.jsx';
import './styles/index.css';

// Условная загрузка полифилла нативного <input type="checkbox" switch>
if (typeof HTMLInputElement !== 'undefined' && !('switch' in HTMLInputElement.prototype)) {
  import('input-switch-polyfill');
}

// Синхронизация aria-expanded и fallback для popover="hint" (согласно interest-triggered-tooltips)
if (typeof document !== 'undefined') {
  const probe = document.createElement('div');
  probe.popover = 'hint';
  if (probe.popover !== 'hint') {
    document.addEventListener(
      'beforetoggle',
      ({ target, newState }) => {
        if (!(target instanceof HTMLElement)) return;
        const isToggletip =
          target.getAttribute('popover') === 'hint' &&
          document.querySelector(`[popovertarget="${CSS.escape(target.id)}"]`);
        if (newState === 'open' && isToggletip) {
          target.popover = 'auto';
        }
      },
      true
    );
  }

  // Capturing-слушатель toggle (событие toggle не всплывает)
  document.addEventListener(
    'toggle',
    ({ target, newState }) => {
      if (!(target instanceof HTMLElement) || !target.id) return;
      const triggers = document.querySelectorAll(`[interestfor="${CSS.escape(target.id)}"]`);
      triggers.forEach((btn) => btn.setAttribute('aria-expanded', String(newState === 'open')));
    },
    true
  );

  // Условная загрузка interestfor полифилла только при отсутствии нативной поддержки
  if (typeof HTMLButtonElement !== 'undefined' && !('interestForElement' in HTMLButtonElement.prototype)) {
    import('interestfor');
  }
}

const viewHash = typeof window !== 'undefined' ? window.location.hash : '';
const rootMode = viewHash === '#popup' ? 'popup' : viewHash === '#taskbar' ? 'taskbar' : 'main';
if (typeof document !== 'undefined') {
  document.documentElement.setAttribute('data-view', rootMode);
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {rootMode === 'popup' ? <TrayPopupView /> : rootMode === '#taskbar' || rootMode === 'taskbar' ? <TaskbarStripView /> : <App />}
  </React.StrictMode>
);
