import { cp, readFile, readdir, rm } from 'node:fs/promises'
import { build } from 'esbuild'

const testing = process.argv.includes('--ui')
const out = testing ? '.ui-test' : 'dist'
// The UI build keeps src/ and tests/ as siblings so test modules can import the app.
const app = testing ? out + '/src' : out
await cp('public', app, { recursive: true })
const keyStorage = app + '/ai/key-storage.js'
await build({
  entryPoints: [keyStorage],
  outfile: keyStorage,
  allowOverwrite: true,
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
})
for (const name of ['post-quantum', 'hashes', 'curves']) {
  await cp(`node_modules/@noble/${name}/LICENSE`, `${app}/licenses/noble-${name}-LICENSE.txt`)
}
if (testing) {
  await cp('tests/kitchen-sink.html', out + '/kitchen-sink.html')
  await cp('tests/kitchen-sink.css', app + '/kitchen-sink.css')
} else {
  // Remove artifacts emitted by older production builds without deleting unrelated files.
  for (const ext of ['html', 'js', 'css']) await rm(out + '/kitchen-sink.' + ext, { force: true })
  for (const path of await readdir(out, { recursive: true })) {
    if (/kitchen-sink|^(tests|\.ui-test)(\/|$)/i.test(path))
      throw Error('테스트 파일이 배포 폴더에 포함되어 있습니다. ' + path)
    if (/\.(html|js|css)$/.test(path) && /kitchen-sink|ui-kitchen|키친 싱크/.test(await readFile(out + '/' + path, 'utf8')))
      throw Error('테스트 페이지 참조가 남아 있습니다. ' + path)
  }
}
