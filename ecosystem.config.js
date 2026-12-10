// PM2: pm2 start ecosystem.config.js && pm2 save && pm2 startup  (2 app: chicong-web + chicong-bios)
// Chế độ fork, 1 instance: SQLite + SSE giữ trạng thái trong 1 tiến trình
module.exports = {
  apps: [{
    name: 'chicong-web',
    script: 'server.js',
    cwd: __dirname,
    exec_mode: 'fork',
    instances: 1,
    autorestart: true,
    max_memory_restart: '400M',
    node_args: '--max-old-space-size=384',
    env: { NODE_ENV: 'production' },
    out_file: 'logs/out.log',
    error_file: 'logs/error.log',
    time: true,
    kill_timeout: 5000, // chờ đóng kết nối (SSE) trước khi tắt
  }, {
    // Dịch vụ xử lý file BIOS (trang Fix BIOS): chỉ nghe 127.0.0.1:8765, web làm proxy — không mở port ra LAN
    name: 'chicong-bios',
    script: 'bios_service/server.py',
    interpreter: 'python3',
    args: '--host 127.0.0.1 --port 8765',
    cwd: __dirname,
    exec_mode: 'fork',
    instances: 1,
    autorestart: true,
    max_memory_restart: '600M', // so 2 file 64 MB cần ~300-400 MB
    env: { PYTHONUNBUFFERED: '1' },
    out_file: 'logs/bios-out.log',
    error_file: 'logs/bios-error.log',
    time: true,
  }],
};
