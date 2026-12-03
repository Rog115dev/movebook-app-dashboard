const fs = require('fs');
const dns = require('dns');
const path = require('path');
const mongoose = require('mongoose');

dns.setServers(['8.8.8.8', '1.1.1.1']);
dns.setDefaultResultOrder('ipv4first');

const envPath = path.join(__dirname, '..', '.env.local');
const env = Object.fromEntries(
  fs
    .readFileSync(envPath, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    })
);

const uri = env.MONGODB_URI;
if (!uri) {
  console.error('No MONGODB_URI in .env.local');
  process.exit(1);
}
if (/<db_password>|USER:PASSWORD|CLUSTER\.mongodb\.net/i.test(uri)) {
  console.error('MONGODB_URI still has a placeholder. Put the real Atlas password in.');
  process.exit(1);
}

function redact(u) {
  return u.replace(/:\/\/([^@/]+)@/, '://***@');
}

/** Build alternate forms of the same credentials for VPN/DNS quirks. */
function variants(raw) {
  const list = [raw];
  try {
    // Encode unescaped special chars in password if present as raw !
    if (raw.includes('!') && !raw.includes('%21')) {
      list.push(raw.replace(/!(?=[^@]*@)/, '%21'));
    }
    // Standard (non-SRV) Atlas string — works when VPN breaks querySrv
    if (/^mongodb\+srv:\/\//i.test(raw)) {
      const m = raw.match(
        /^mongodb\+srv:\/\/([^:]+):([^@]+)@([^/?]+)\/?([^?]*)?\??(.*)?$/i
      );
      if (m) {
        const user = m[1];
        const pass = m[2];
        const db = (m[4] || 'fitai-coach').replace(/^\//, '') || 'fitai-coach';
        const standard =
          `mongodb://${user}:${pass}` +
          `@ac-xpr8xdz-shard-00-00.bqlv3tk.mongodb.net:27017,` +
          `ac-xpr8xdz-shard-00-01.bqlv3tk.mongodb.net:27017,` +
          `ac-xpr8xdz-shard-00-02.bqlv3tk.mongodb.net:27017/` +
          `${db}?ssl=true&replicaSet=atlas-mohg1l-shard-0&authSource=admin&retryWrites=true&w=majority`;
        list.push(standard);
      }
    }
  } catch {
    // ignore
  }
  return [...new Set(list)];
}

(async () => {
  const tries = variants(uri);
  for (const [i, u] of tries.entries()) {
    process.stdout.write(`Trying #${i + 1} ${redact(u).slice(0, 90)}... `);
    try {
      await mongoose.connect(u, {
        serverSelectionTimeoutMS: 20000,
        connectTimeoutMS: 20000,
      });
      console.log('OK');
      console.log('  db:', mongoose.connection.name);
      const cols = await mongoose.connection.db.listCollections().toArray();
      console.log(
        '  collections:',
        cols.map((c) => c.name).join(', ') || '(none yet)'
      );
      await mongoose.disconnect();
      process.exit(0);
    } catch (e) {
      console.log('FAIL');
      console.log('  ', e.message);
      try {
        await mongoose.disconnect();
      } catch {
        // ignore
      }
    }
  }
  console.error('\nReached Atlas, but authentication failed.');
  console.error('In Atlas → Database Access:');
  console.error('  1) Edit user "Chris" (or create it)');
  console.error('  2) Reset password to a known value');
  console.error('  3) Update MONGODB_URI (URL-encode special chars, e.g. ! → %21)');
  console.error('Also Network Access → allow your IP (or 0.0.0.0/0 for testing).');
  process.exit(1);
})();
