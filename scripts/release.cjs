const fs=require("node:fs"),crypto=require("node:crypto"),path=require("node:path");
const root=path.resolve(__dirname,".."),read=p=>fs.readFileSync(path.join(root,p));
const version=read("sw.js").toString().match(/const VERSION='(\d+\.\d+\.\d+)'/)?.[1];
if(!version||!read("app.js").toString().includes('const APP_VERSION="'+version+'"')||!read("index.html").toString().includes('app.js?v='+version)||!read("index.html").toString().includes('style.css?v='+version)||!read("index.html").toString().includes('CalcLab V'+version+'</title>'))throw Error("Release versions do not match");
const files=['./index.html','./style.css?v='+version,'./app.js?v='+version,'./manifest.webmanifest','./icons/icon-192.png','./icons/icon.svg'];
const assets=Object.fromEntries(files.map(p=>[p,crypto.createHash("sha256").update(read(p.split('?')[0])).digest("hex")]));
const contents=JSON.stringify({version,assets},null,2)+"\n",target=path.join(root,"release.json");
if(process.argv.includes("--check")){if(!fs.existsSync(target)||fs.readFileSync(target,"utf8")!==contents)throw Error("Release manifest is stale; generate with node scripts/release.cjs");console.log("Release manifest verified",version);}
else{fs.writeFileSync(target,contents);console.log("Release manifest generated",version);}
