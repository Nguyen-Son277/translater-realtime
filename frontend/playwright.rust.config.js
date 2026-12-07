import config from './playwright.config.js';

// Run the existing browser contracts on isolated ports, with the Rust binary
// and deterministic model/gateway fixtures instead of real network inference.
export default {
  ...config,
  use: { ...config.use, baseURL: 'http://127.0.0.1:5189' },
  webServer: [
    { command: 'python3 ../rust/server/tests/browser_server.py', url: 'http://127.0.0.1:8019/health/ready', reuseExistingServer: false },
    { command: 'npm run dev -- --host 127.0.0.1 --port 5189 --strictPort', url: 'http://127.0.0.1:5189', env: { VITE_PROXY_TARGET: 'http://127.0.0.1:8019' }, reuseExistingServer: false },
  ],
};
