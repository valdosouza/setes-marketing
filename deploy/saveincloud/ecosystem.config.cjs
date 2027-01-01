/* global module -- linha só da cópia do repositório, para o eslint passar; o arquivo do nó não tem esta linha */
// PM2 do setes-marketing na SaveInCloud (nó Node.js 279324).
// O original mora em /home/jelastic/ecosystem.config.cjs; o ROOT tem um atalho para ele,
// porque o serviço da plataforma só procura o PROCESS_MANAGER_FILE dentro do ROOT.
// Os segredos e as portas vêm do /home/jelastic/ROOT/.env (atalho para /home/jelastic/.env.saveincloud).
const cwd = '/home/jelastic/ROOT';
const comum = {
  cwd,
  exec_mode: 'fork',
  instances: 1,
  autorestart: true,
  max_restarts: 10,
  restart_delay: 5000,
  env: { NODE_ENV: 'production' },
};

module.exports = {
  apps: [
    { ...comum, name: 'captura', script: 'apps/captura/dist/main.js' },
    { ...comum, name: 'orquestrador', script: 'apps/orquestrador/dist/main.js',
      env: { ...comum.env, PLAYWRIGHT_BROWSERS_PATH: '/home/jelastic/chromium' } },
    { ...comum, name: 'mcp-ideias', script: 'mcps/ideias/dist/main.js', args: '--http' },
  ],
};
