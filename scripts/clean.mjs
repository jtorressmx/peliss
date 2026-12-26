import { lstatSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const artifacts = {
   '.': {
      paths: [
         'node_modules',
         'dist',
         'coverage',
         '.expo',
         '.eslintcache',
         '.gradle',
         '.kotlin',
         '.cxx',
      ],
      files: /(?:\.log|\.tsbuildinfo)$|^npm-debug\./,
   },
   android: { paths: ['build', '.gradle', '.kotlin', '.cxx'] },
   'android/app': { paths: ['build', '.gradle', '.kotlin', '.cxx'] },
   ios: { paths: ['build', 'Pods', 'DerivedData'] },
};

/**
 * Finds an artifact directory without following symbolic links.
 * @param {string} relativePath Slash-separated path relative to the project root.
 * @returns {string | undefined} The directory path, if all of its components are directories.
 */
function findDirectory(relativePath) {
   let directory = root;
   for (const part of relativePath.split('/')) {
      directory = join(directory, part);
      if (!lstatSync(directory, { throwIfNoEntry: false })?.isDirectory()) return undefined;
   }
   return directory;
}

for (const [relativePath, { paths, files }] of Object.entries(artifacts)) {
   const directory = findDirectory(relativePath);
   if (!directory) continue;

   for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (paths.includes(entry.name) || (entry.isFile() && files?.test(entry.name))) {
         rmSync(join(directory, entry.name), { recursive: true, force: true, maxRetries: 3 });
      }
   }
}
