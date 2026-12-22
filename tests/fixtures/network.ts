export class NetworkProbe {
  async up() {
    const net = process.getBuiltinModule('node:net');
    await new Promise<void>((resolve, reject) => {
      const host = process.platform === 'linux' ? '192.0.2.1' : '127.0.0.1';
      const socket = net.connect(1, host, () => {
        socket.destroy();
        resolve();
      });
      socket.on('error', reject);
    });
  }

  down() {
    for (;;) { /* Wait for the parent's deadline. */ }
  }
}
