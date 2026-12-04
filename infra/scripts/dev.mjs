// Starts the API, the job worker and the web dev server; stopping this process stops all three.
import { spawn } from 'node:child_process';

const processes = [
  ['api', ['run', 'dev', '-w', '@elearning/api']],
  ['worker', ['run', 'dev:worker', '-w', '@elearning/api']],
  ['web', ['run', 'dev', '-w', '@elearning/web']],
].map(([name, args]) => {
  // The API always listens on 3000, where the Vite proxy sends /api, even when a launcher
  // exports PORT for the web dev server.
  const env = { ...process.env, PORT: '3000' };
  const child = spawn('npm', args, { stdio: 'inherit', shell: process.platform === 'win32', env });
  child.on('exit', (code) => {
    console.log(`[${name}] exited with code ${code}`);
    for (const other of processes) if (other !== child) other.kill();
    process.exitCode = code ?? 0;
  });
  return child;
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    for (const child of processes) child.kill();
  });
}
