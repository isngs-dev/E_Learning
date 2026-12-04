// Starts the API and the web dev server together; stopping this process stops both.
import { spawn } from 'node:child_process';

const processes = [
  ['api', ['run', 'dev', '-w', '@elearning/api']],
  ['web', ['run', 'dev', '-w', '@elearning/web']],
].map(([name, args]) => {
  const child = spawn('npm', args, { stdio: 'inherit', shell: process.platform === 'win32' });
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
