import { mkdir, copyFile, writeFile } from 'node:fs/promises';
const files = ['index.html', 'style.css', 'src/app.mjs', 'src/audio.mjs', 'src/rhythm.mjs'];
for (const path of files) {
  await mkdir(`dist/${path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''}`, { recursive: true });
  await copyFile(path, `dist/${path}`);
}
await writeFile('dist/.nojekyll', '');
console.log(`Built ${files.length} static files in dist/`);
