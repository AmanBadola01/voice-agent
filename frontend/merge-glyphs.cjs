const fs=require('fs')
const p=__dirname+'/'
const cat=(prefix)=>{let i=0,s='';while(true){const f=p+prefix+i+'.part';if(!fs.existsSync(f))break;s+=fs.readFileSync(f,'utf8');i++}return s}
fs.writeFileSync(p+'glyph-b64-0.txt',cat('_g0'))
fs.writeFileSync(p+'glyph-b64-1.txt',cat('_g1'))
console.log('merged',fs.statSync(p+'glyph-b64-0.txt').size,fs.statSync(p+'glyph-b64-1.txt').size)
