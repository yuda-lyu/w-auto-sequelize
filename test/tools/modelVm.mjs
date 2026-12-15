import fs from 'fs'
import path from 'path'
import vm from 'vm'
import sqlite3 from 'sqlite3'
import was from '../../src/WAutoSequelize.mjs'


//共用測試夾具(rulebook R12): 產出之模型檔以vm於獨立context載入, 以替身sequelize與DataTypes執行, 斷言: 載入成功、內容與資料庫之原文逐字相同、context之全域未被設定;
//暫存檔放test/_tmp/<案名>/(由各測試於after刪除)


//GLOBAL_FLAG, 危險字串內嘗試設定之全域旗標名(產出之檔若執行了資料庫內之文字, 則context會多出此全域)
const GLOBAL_FLAG = 'X'


//tok, DataTypes之替身: 任意屬性與呼叫皆回傳記錄路徑之token, String(token)為其路徑(如DataTypes.INTEGER(11).UNSIGNED)
function tok(p) {
    let f = function() {}
    return new Proxy(f, {
        get(t, k) {
            if (k === Symbol.toPrimitive) {
                return () => p
            }
            if (typeof k === 'symbol') {
                return undefined
            }
            return tok(p + '.' + k)
        },
        apply(t, th, args) {
            return tok(p + '(' + args.map((a) => JSON.stringify(a)).join(',') + ')')
        },
    })
}


//loadModel, 於獨立context載入模型檔並以替身執行, 回傳{ ok, err, name, attrs, opts, keys, newGlobals }; attrs之值為各欄位設定(token轉為其路徑字串, sequelize.fn與literal轉為{ fn }、{ literal })
function loadModel(code) {
    let ctx = vm.createContext({ module: { exports: {} } })
    let before = Object.getOwnPropertyNames(ctx)
    let out = { ok: false, err: null, name: null, attrs: null, opts: null, keys: null, newGlobals: [] }
    try {
        vm.runInContext(code, ctx)
        let seq = {
            define: (name, attrs, opts) => {
                out.name = name
                out.attrs = attrs
                out.opts = opts
                out.keys = Object.getOwnPropertyNames(attrs)
                return { name }
            },
            fn: (n) => ({ fn: n }),
            literal: (s) => ({ literal: s }),
        }
        ctx.module.exports(seq, tok('DataTypes'))
        out.ok = true
        //token轉字串
        for (let k of out.keys) {
            let a = out.attrs[k]
            if (a && typeof a === 'object') {
                for (let kk of Object.getOwnPropertyNames(a)) {
                    if (typeof a[kk] === 'function') {
                        a[kk] = String(a[kk])
                    }
                }
            }
        }
    }
    catch (err) {
        out.err = err
    }
    out.newGlobals = Object.getOwnPropertyNames(ctx).filter((k) => !before.includes(k) && k !== 'module')
    return out
}


//qi, SQL識別字(雙引號, 內含之雙引號加倍)
function qi(s) {
    return '"' + s.replace(/"/g, '""') + '"'
}


//qs, SQL字串字面值(單引號, 內含之單引號加倍)
function qs(s) {
    return '\'' + s.replace(/'/g, '\'\'') + '\''
}


//exec, 於sqlite檔執行一組sql
function exec(file, sqls) {
    return new Promise((resolve, reject) => {
        let db = new sqlite3.Database(file)
        db.serialize(() => {
            for (let s of sqls) {
                db.run(s, (e) => {
                    if (e) {
                        reject(new Error(`建表失敗: ${e.message}`))
                    }
                })
            }
            db.close(() => resolve())
        })
    })
}


//gen, 建立sqlite檔(依sqls)並以WAutoSequelize寫出模型檔至dir/models, 回傳{ res, files, models }: models為各檔載入之結果(檔名為鍵), 另回傳寫出之檔名清單
async function gen(dir, sqls, ex = {}) {
    fs.mkdirSync(dir, { recursive: true })
    let db = path.join(dir, 'a.sqlite')
    let md = path.join(dir, 'models')
    fs.rmSync(db, { force: true })
    fs.rmSync(md, { recursive: true, force: true })
    await exec(db, sqls)
    let res = null
    let rej = null
    let state = 'resolved'
    try {
        res = await was({ database: db, username: 'u', password: 'p', dialect: 'sqlite', directory: md, port: 1, storage: db, ...ex })
    }
    catch (err) {
        state = 'rejected'
        rej = err
    }
    let files = fs.existsSync(md) ? fs.readdirSync(md).sort() : []
    let models = {}
    for (let f of files) {
        models[f] = loadModel(fs.readFileSync(path.join(md, f), 'utf8'))
    }
    return { state, res, rej, files, models, md, db }
}


//dbAll, 於sqlite檔執行一句查詢並回傳全部列(供取得資料庫之原文, 作為斷言之預期值)
function dbAll(file, sql) {
    return new Promise((resolve, reject) => {
        let db = new sqlite3.Database(file)
        db.all(sql, (e, rows) => {
            db.close(() => (e ? reject(e) : resolve(rows)))
        })
    })
}


//genText, 建立sqlite檔(依sqls)並以AutoSequelize(directory為空, 不寫檔)取各表之模型檔文字: 回傳{ err, text, tables, foreignKeys, db }; 用於表名不一定可作為檔名之案(檔名檢查只在寫檔時), text之鍵為表名
//Auto為auto-sequelize.js之匯出(CJS), ex為追加之AutoSequelize選項(如additional、camelCase、camelCaseForFileName、directory); isFileName為注入之檔名判斷(預設只要求非空字串, 寫檔之案須傳wsemi之isFileName)
function genText(Auto, dir, sqls, ex = {}, isFileName = (n) => typeof n === 'string' && n !== '') {
    fs.mkdirSync(dir, { recursive: true })
    let db = path.join(dir, 'a.sqlite')
    fs.rmSync(db, { force: true })
    return exec(db, sqls).then(() => new Promise((resolve) => {
        let auto = new Auto(db, 'u', 'p', { dialect: 'sqlite', storage: db, directory: '', logging: false, ...ex }, () => {}, isFileName)
        auto.run((err, text) => {
            resolve({ err: err || null, text: text || null, tables: auto.tables, foreignKeys: auto.foreignKeys, db })
        })
    }))
}


export { GLOBAL_FLAG, tok, loadModel, qi, qs, exec, dbAll, gen, genText }
