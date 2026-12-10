import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const files = ['index.html', 'style.css', 'src/app.mjs', 'src/audio.mjs', 'src/rhythm.mjs'];
const sources = new Map(await Promise.all(files.map(async path => [path, await readFile(path, 'utf8')])));
// A single content-derived version covers the entire module graph, including
// dependencies whose importer did not change. Paths stay relative for Pages.
const hash = createHash('sha256');
for (const [path, content] of sources) hash.update(path).update('\0').update(content).update('\0');
const version = hash.digest('hex').slice(0, 12);
for (const [path, source] of sources) {
  let content = source;
  if (path === 'index.html') {
    content = content.replace('href="./style.css"', `href="./style.css?v=${version}"`)
      .replace('src="./src/app.mjs"', `src="./src/app.mjs?v=${version}"`);
  } else if (path.endsWith('.mjs')) {
    content = content.replace(/(from\s+['"])(\.\/[^'"?]+\.mjs)(['"])/g, `$1$2?v=${version}$3`);
  }
  await mkdir(`dist/${path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''}`, { recursive: true });
  await writeFile(`dist/${path}`, content);
}
await writeFile('dist/.nojekyll', '');
console.log(`Built ${files.length} static files in dist/ (version ${version})`);
