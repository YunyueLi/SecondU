import React from 'react';
import { createRoot } from 'react-dom/client';
import { AppsSDKUIProvider } from '@openai/apps-sdk-ui/components/AppsSDKUIProvider';
import './site.css';
import '@fontsource-variable/albert-sans';
import App from './App';
import { SiteLanguageProvider } from './site-language';
import { SiteThemeProvider } from './site-theme';
import { SiteMotionProvider } from './site-motion';
import './visual-refresh.css';
if (import.meta.env.DEV && new URLSearchParams(location.search).get('perf') === '1')
  void import('./dev-performance').then(({ installPerformanceProbe }) => {
    const dispose = installPerformanceProbe();
    import.meta.hot?.dispose(dispose);
  });
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <SiteLanguageProvider>
      <SiteThemeProvider>
        <SiteMotionProvider>
          <AppsSDKUIProvider linkComponent="a">
            <App />
          </AppsSDKUIProvider>
        </SiteMotionProvider>
      </SiteThemeProvider>
    </SiteLanguageProvider>
  </React.StrictMode>,
);
