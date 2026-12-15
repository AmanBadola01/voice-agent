const fs=require('fs')
const p=__dirname+'/'
let s=''
for(let i=0;i<20;i++){const f=p+'_b641_'+i+'.part';if(!fs.existsSync(f))break;s+=fs.readFileSync(f,'utf8')}
fs.writeFileSync(p+'glyph-b64-1.txt',s)
console.log('glyph-b64-1',s.length)
