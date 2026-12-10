// Asks `url` for its page over HTTP/2, trusting only the system's certificate store, and prints
// the protocol and the status, as `curl --http2 -w "%{http_version} %{http_code}"` would: exit 0
// on `2 200`, 1 otherwise. On the Windows and macOS runners curl cannot do it: Git's and the
// system's curl on Windows are built without HTTP/2.
//
//   node h2.mjs <url>

import { connect } from 'node:http2';
import { getCACertificates } from 'node:tls';

const [url] = process.argv.slice(2);
if (!url) {
  console.error('usage: node h2.mjs <url>');
  process.exit(2);
}

const fail = (why) => {
  console.error(`${url}: ${why}`);
  process.exit(1);
};
setTimeout(() => fail('timed out'), 30_000).unref();

const session = connect(url, { ca: getCACertificates('system') });
session.on('error', (error) => fail(error.message));

const { pathname, search } = new URL(url);
const request = session.request({ ':path': pathname + search });
request.on('error', (error) => fail(error.message));
request.on('response', (headers) => {
  const status = headers[':status'];
  console.log(`2 ${status}`);
  request.resume();
  request.on('end', () => {
    session.close();
    process.exit(status === 200 ? 0 : 1);
  });
});
request.end();
