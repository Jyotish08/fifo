import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const assetsDir = path.join(distDir, 'assets');

const errors = [];

function assert(condition, message) {
  if (!condition) {
    errors.push(message);
  }
}

// 1. Ensure viteSingleFile is not reintroduced
const viteConfig = fs.readFileSync(path.join(rootDir, 'vite.config.ts'), 'utf8');
assert(
  !/viteSingleFile|vite-plugin-singlefile/.test(viteConfig),
  'vite.config.ts must not import or register viteSingleFile / vite-plugin-singlefile.',
);

const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
assert(
  !pkg.dependencies?.['vite-plugin-singlefile'] && !pkg.devDependencies?.['vite-plugin-singlefile'],
  'package.json must not depend on vite-plugin-singlefile.',
);

// 2. Ensure dist/index.html is a small shell referencing hashed /assets/ files
const indexHtmlPath = path.join(distDir, 'index.html');
assert(fs.existsSync(indexHtmlPath), 'dist/index.html does not exist. Run npm run build first.');
const indexHtml = fs.existsSync(indexHtmlPath) ? fs.readFileSync(indexHtmlPath, 'utf8') : '';
const indexHtmlBytes = Buffer.byteLength(indexHtml, 'utf8');
assert(
  indexHtmlBytes > 0 && indexHtmlBytes < 20 * 1024,
  `dist/index.html is too large (${indexHtmlBytes} bytes); expected a lightweight HTML shell (< 20 kB).`,
);

// 3. Ensure static cache headers are copied into dist/_headers
const headersPath = path.join(distDir, '_headers');
assert(fs.existsSync(headersPath), 'dist/_headers does not exist (expected from public/_headers).');
if (fs.existsSync(headersPath)) {
  const headersContent = fs.readFileSync(headersPath, 'utf8');
  assert(
    /\/assets\/\*[\s\S]*Cache-Control:\s*public,\s*max-age=31536000,\s*immutable/.test(headersContent),
    'dist/_headers must configure immutable long-term caching for /assets/*.',
  );
  assert(
    /\/index\.html[\s\S]*Cache-Control:[^\n]*(max-age=0|no-cache|must-revalidate)/.test(headersContent),
    'dist/_headers must configure revalidation for /index.html.',
  );
}

// 4. Inspect dist/assets/
assert(fs.existsSync(assetsDir), 'dist/assets/ directory does not exist.');
const assetFiles = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir) : [];
const jsFiles = assetFiles.filter((f) => f.endsWith('.js'));
const cssFiles = assetFiles.filter((f) => f.endsWith('.css'));

assert(jsFiles.length >= 10, `Expected split JS chunks in dist/assets/, found only ${jsFiles.length}.`);
assert(cssFiles.length >= 2, `Expected separate app and KaTeX CSS files in dist/assets/, found ${cssFiles.length}.`);

const expectedChunkPrefixes = [
  'vendor-react-',
  'vendor-codemirror-',
  'vendor-katex-',
  'codemirror-vim-',
  'lang-cpp-',
  'lang-python-',
  'lang-rust-',
  'lang-java-',
  'WorkspacePage-',
  'ProblemsetPage-',
  'ContestsPage-',
  'ContestPage-',
  'SubmissionsPage-',
  'ProfilePage-',
];

for (const prefix of expectedChunkPrefixes) {
  assert(
    jsFiles.some((f) => f.startsWith(prefix)),
    `Missing expected split JS chunk matching "${prefix}*.js" in dist/assets/.`,
  );
}

// 5. Inspect entry assets referenced directly by dist/index.html
const referencedAssets = [];
for (const match of indexHtml.matchAll(/(?:src|href)="\/assets\/([^"]+)"/g)) {
  referencedAssets.push(match[1]);
}

assert(
  referencedAssets.some((f) => f.endsWith('.js')),
  'dist/index.html must reference an external hashed entry JS file under /assets/.',
);
assert(
  referencedAssets.some((f) => f.endsWith('.css')),
  'dist/index.html must reference an external hashed entry CSS file under /assets/.',
);

const forbiddenEntryNames = [
  'vendor-codemirror',
  'vendor-katex',
  'codemirror-vim',
  'lang-cpp',
  'lang-python',
  'lang-rust',
  'lang-java',
  'WorkspacePage',
];

for (const asset of referencedAssets) {
  for (const forbidden of forbiddenEntryNames) {
    assert(
      !asset.startsWith(`${forbidden}-`),
      `dist/index.html must not eagerly load or preload "${asset}".`,
    );
  }
}

const forbiddenJsPatterns = [
  {
    name: 'CodeMirror runtime',
    regex: /cm-lineWrapping|cm-scroller|cm-gutterElement|@uiw\/react-codemirror|@codemirror\/view/,
  },
  {
    name: 'CodeMirror Vim runtime',
    regex: /cm-fat-cursor|@replit\/codemirror-vim|CodeMirror\.Vim/,
  },
  {
    name: 'KaTeX runtime',
    regex: /KaTeX_Main|katex-html|KaTeX parse error|katex\.renderToString/,
  },
];

const forbiddenCssPatterns = [
  {
    name: 'KaTeX stylesheet/fonts',
    regex: /KaTeX_Main|katex-html|KaTeX_Math/,
  },
];

for (const asset of referencedAssets) {
  const assetPath = path.join(assetsDir, asset);
  if (!fs.existsSync(assetPath)) {
    errors.push(`Referenced entry asset missing on disk: dist/assets/${asset}`);
    continue;
  }
  const content = fs.readFileSync(assetPath, 'utf8');
  if (asset.endsWith('.js')) {
    const staticImports = [...content.matchAll(/import\s+[^;]*?from\s*["']\.\/([^"']+)["']/g)].map(
      (m) => m[1],
    );
    for (const forbidden of forbiddenEntryNames) {
      assert(
        !staticImports.some((imp) => imp.startsWith(`${forbidden}-`)),
        `Entry JS "${asset}" must not statically import "${forbidden}-*.js".`,
      );
    }
    for (const { name, regex } of forbiddenJsPatterns) {
      assert(
        !regex.test(content),
        `Entry JS "${asset}" contains leaked ${name} code.`,
      );
    }
  } else if (asset.endsWith('.css')) {
    for (const { name, regex } of forbiddenCssPatterns) {
      assert(
        !regex.test(content),
        `Entry CSS "${asset}" contains leaked ${name}.`,
      );
    }
  }
}

// 6. Ensure WorkspacePage chunk does not statically import Vim or all language grammars
const workspaceChunkName = jsFiles.find((f) => f.startsWith('WorkspacePage-'));
if (workspaceChunkName) {
  const wsContent = fs.readFileSync(path.join(assetsDir, workspaceChunkName), 'utf8');
  const staticImports = [...wsContent.matchAll(/import\s+[^;]*?from\s*["']\.\/([^"']+)["']/g)].map(
    (m) => m[1],
  );
  for (const forbidden of ['codemirror-vim-', 'lang-cpp-', 'lang-python-', 'lang-rust-', 'lang-java-']) {
    assert(
      !staticImports.some((imp) => imp.startsWith(forbidden)),
      `WorkspacePage chunk (${workspaceChunkName}) must not statically import "${forbidden}*.js".`,
    );
  }
}

if (errors.length > 0) {
  console.error('Build verification FAILED:');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log('Build verification PASSED.');
console.log(`  dist/index.html: ${(indexHtmlBytes / 1024).toFixed(2)} kB`);
console.log(`  Entry assets: ${referencedAssets.join(', ')}`);
console.log(`  Total split JS chunks: ${jsFiles.length}, CSS files: ${cssFiles.length}`);
