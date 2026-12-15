const fs=require('fs')
const path=require('path')
const root=__dirname
const chunks=[
'chunk-b64-1-a.txt',
'chunk-b64-1-b.txt'
]
// base64 payloads are in sibling b64chunks/*.b64 on agent; we write via local_write to b64chunks first
