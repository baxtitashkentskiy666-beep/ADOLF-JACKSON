const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const certsDir = path.join(__dirname, '..', 'certs');
fs.mkdirSync(certsDir, { recursive: true });

const keyPath = path.join(certsDir, 'server.key');
const certPath = path.join(certsDir, 'server.crt');

try {
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048',
    '-keyout', keyPath,
    '-out', certPath,
    '-days', '365',
    '-nodes',
    '-subj', '/CN=localhost'
  ], { stdio: 'inherit' });
  console.log('✅ Самоподписанный SSL-сертификат создан:');
  console.log('   Key:', keyPath);
  console.log('   Cert:', certPath);
} catch (err) {
  console.error('❌ Не удалось запустить openssl. Убедитесь, что OpenSSL установлен в PATH, или используйте Nginx/Caddy/ngrok для HTTPS.');
  process.exit(1);
}
