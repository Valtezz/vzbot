#!/usr/bin/env node

/**
 * Entry point for standalone mode (npm start).
 * Starts the bot backend and opens NW.js desktop window.
 */

const { startBot } = require('./src/server.js');

async function main() {
  console.log('🚀 Starting VzBot in standalone mode...');
  
  try {
    await startBot({
      dataDir: process.cwd(),
      autoOpenUi: true
    });
    
    // Keep process alive
    const keepAliveTimer = setInterval(() => {}, 1000 * 60);
    process.on('SIGINT', () => {
      clearInterval(keepAliveTimer);
      process.exit(0);
    });
    
  } catch (error) {
    console.error('❌ Failed to start VzBot:', error);
    process.exit(1);
  }
}

// Если файл запущен напрямую (не импортирован)
if (require.main === module) {
  main().catch(error => {
    console.error('Fatal error:', error);
    process.exit(1);
  });
}