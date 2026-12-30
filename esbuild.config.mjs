import {build,context} from 'esbuild';
import {mkdir,copyFile} from 'node:fs/promises';
const options={entryPoints:["src/main.ts"],bundle:true,external:["obsidian"],format:'cjs',platform:'browser',target:'es2020',outfile:'dist/main.js',sourcemap:'external',logLevel:'info'};
await mkdir('dist',{recursive:true});
await copyFile('manifest.json','dist/manifest.json');
await copyFile('styles.css','dist/styles.css');
if(process.argv.includes('--watch'))await(await context(options)).watch();else await build(options);
