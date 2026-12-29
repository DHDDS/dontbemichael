import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import brandMark from '@brandkit/logo/mark/struck-m-light.svg?url';
import brandMarkDark from '@brandkit/logo/mark/struck-m-dark.svg?url';
import '../design/global.css';
import '../i18n';
import { setAppTheme } from '../design/theme';
import { StaffApp, StaffCrash } from './StaffApp';

// Light or dark as the computer is: this window has no settings of its own.
const dark = window.matchMedia('(prefers-color-scheme: dark)');
const follow = (): void => setAppTheme(dark.matches ? 'dark' : 'light');
follow();
dark.addEventListener('change', follow);

const icon = document.createElement('link');
icon.rel = 'icon';
icon.type = 'image/svg+xml';
icon.href = brandMark;
document.head.appendChild(icon);

createRoot(document.getElementById('root')!).render(<StrictMode><StaffCrash><StaffApp marks={{ light: brandMark, dark: brandMarkDark }} /></StaffCrash></StrictMode>);
