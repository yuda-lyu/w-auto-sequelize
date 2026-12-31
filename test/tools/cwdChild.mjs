//api-cwd之子行程: 呼叫WAutoSequelize後立即(未經任何等待)切換工作目錄, 完成後以一列JSON印出結果
//用法: node test/tools/cwdChild.mjs <WAutoSequelize.mjs之網址> <切換到之資料夾> <opt之JSON>
import crypto from 'crypto'

let [, , url, to, opt] = process.argv
let was = (await import(url)).default

//占住執行緒池(由測試設為一個執行緒): 其後排入之工作(sqlite開檔)必於切換工作目錄之後才開始
crypto.pbkdf2('a', 'b', 300000, 32, 'sha256', () => {})

let pm = was(JSON.parse(opt))
process.chdir(to)

let r = await pm.then((res) => ({ state: 'resolved', tables: Object.keys(res.tables) }), (err) => ({ state: 'rejected', msg: String((err && err.message) || err) }))
process.stdout.write(JSON.stringify({ ...r, cwd: process.cwd() }))
