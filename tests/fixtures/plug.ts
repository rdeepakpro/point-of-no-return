import { session, night } from '../../src/crew/session.js';
import { clock, fake, options } from './crew.js';

const [root, crash] = process.argv.slice(2);
if (!root) throw new Error('Missing run');
await session(root, clock(), log => {
  const write = log.emit.bind(log);
  log.emit = (...args) => {
    write(...args);
    const point = args[0] === 'step' ? args[1]?.node : `${args[0]}:${args[1]?.node}`;
    if (point === crash) process.kill(process.pid, 'SIGKILL');
  };
  return night(fake(log, crash?.replace(/^effect:/, '')), options);
}, pid => pid === process.pid ? 'current child' : '');
