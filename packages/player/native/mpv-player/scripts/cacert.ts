// Writes Mozilla's root certificates, as this Node has them, for mpv and FFmpeg:
//   node packages/player/native/mpv-player/scripts/cacert.ts
import { writeFileSync } from 'node:fs';
import { rootCertificates } from 'node:tls';
writeFileSync(
  new URL('../ios/resources/cacert.pem', import.meta.url),
  `# Mozilla's root certificates (MPL-2.0), from Node ${process.version}\n${rootCertificates.join('\n')}\n`,
);
console.log(`${rootCertificates.length} certificates`);
