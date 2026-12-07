// Builds dist/index.html: one self-contained page (three.js r128 + app code inlined).
// Netlify runs this on every deploy. Locally: node build.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const r = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const build = (process.env.COMMIT_REF || 'local').slice(0, 7);
const code = r('src/app.js').replace('/*__VR__*/', () => r('src/vr.js') + '\n' + r('src/fixes.js')).replace(/__BUILD__/g, build);
try { new Function(code); } catch (e) { console.error('Syntax error in src/*.js: ' + e.message); process.exit(1); }   // compile only, nothing runs
const html = r('src/page.html') + '<script>\n' + r('src/vendor/three-r128.min.js') + '\n</script>\n<script>\n' + code + '\n</script>\n</body>\n</html>\n';
mkdirSync(new URL('dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('dist/index.html', import.meta.url), html);
console.log(`dist/index.html  ${(html.length / 1024).toFixed(0)} KB  build ${build}`);
