import "./build.mjs";
import {build} from "esbuild";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import {copyFile,mkdir,readFile,rm,writeFile,appendFile} from "node:fs/promises";
import {resolve} from "node:path";

const dir="dist/pages";
await rm(dir,{recursive:true,force:true});
await mkdir(dir+"/vendor",{recursive:true});
const copy=(from,to)=>copyFile(from,dir+"/"+to);
for (const asset of ["extract.js","favicon.svg","folio.svg","vendor/zip.js","vendor/pdf.min.mjs","vendor/pdf.worker.min.mjs","vendor/lora-italic.woff2","vendor/lora-normal.woff2","vendor/dm-sans-normal.woff2","vendor/notices.txt"])await copy("public/"+asset,asset);
await copy("node_modules/sql.js/dist/sql-wasm-browser.wasm","vendor/sql-wasm-browser.wasm");
for(const name of ["sql.js/LICENSE","idb-keyval/LICENCE","react/LICENSE","react-dom/LICENSE"]){
  await appendFile(dir+"/vendor/notices.txt","\n\n"+name+"\n"+await readFile("node_modules/"+name,"utf8"));
}
const css=await readFile("app/globals.css","utf8");
const styles=await postcss([tailwind({optimize:true})]).process(css,{from:resolve("app/globals.css")});
await writeFile(dir+"/folio.css",styles.css.replaceAll("/vendor/","./vendor/"));
const config={
  bundle:true,platform:"browser",target:"es2022",minify:true,format:"iife",
  jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'},
  loader:{".sql":"text"},legalComments:"inline",
};
await build({...config,entryPoints:["portable/main.jsx"],outfile:dir+"/folio.js",
  plugins:[{name:"browser-transport",setup(b){
    b.onResolve({filter:/^\.\/transport\.js$/},()=>({path:resolve("portable/transport.js")}));
  }}],
});
await build({...config,entryPoints:["portable/worker.js"],outfile:dir+"/folio-worker.js"});
await copy("portable/index.html","index.html");
await writeFile(dir+"/.nojekyll","");
console.log("Built the self-contained site in "+dir);
