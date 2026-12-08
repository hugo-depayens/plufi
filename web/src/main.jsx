import { render } from 'preact';
import { initTelegram } from './lib/telegram.js';
import { App } from './app.jsx';
import '@fontsource-variable/onest';
import '@fontsource-variable/unbounded';
import './styles/base.css';
import './styles/app.css';

initTelegram();
render(<App />, document.getElementById('app'));
