import fs from 'fs'
import path from 'path'
import assert from 'assert'
import _ from 'lodash'
import isFileName from 'wsemi/src/isFileName.mjs'
import AutoSequelize from '../src/auto-sequelize.js'
import { loadModel, qi, qs, dbAll, gen, genText } from './tools/modelVm.mjs'
import { DANGER } from './tools/dangerStrs.mjs'


//rulebook R12: 資料庫內之文字(表名、欄名、外鍵之表與欄、型別、預設值、additional)只是資料, 寫入模型檔(JS原始碼)時一律成為字串字面值;
//以真實sqlite檔建表, 產出之模型檔以vm載入並以替身sequelize執行, 斷言: 載入成功、內容與資料庫之原文逐字相同、執行過程未設定任何全域(危險字串內之X=1未被執行);
//語料見tools/dangerStrs.mjs(DANGER); 預期值取自資料庫自身(PRAGMA)或建表時之原文, 不取自被測物之輸出
//第三方限制(sqlite, 皆為sequelize之describeTable, 不屬本套件, 結果為整批reject而非產出壞檔, 於T1b、T2b固定其行為):
// ①sqlite describeTable以反引號包住表名(PRAGMA TABLE_INFO(`表名`)), 表名含反引號者描述失敗;
// ②sqlite describeTable以result[欄名]=描述累積欄位, 欄名為__proto__者改了原型而非自有屬性, 其後之for...in取到原型之type等鍵而拋TypeError;
//   其餘方言之此情形由本套件還原(unit-modelfile以注入之describeTable涵蓋)

let dir = path.resolve('./test/_tmp/api-modelfile')
let hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k)
let own = (o, k) => (hasOwn(o, k) ? o[k] : undefined)

//BT, 含反引號之語料(第三方限制①)
let BT = DANGER.filter(([, s]) => s.indexOf('`') >= 0).map(([, s]) => s)
//OK, 可作為sqlite表名之語料(表名為__proto__者可, 見T1)
let OK = DANGER.filter(([, s]) => s.indexOf('`') < 0).map(([, s]) => s)
//ALL, 全部語料; COLS, 可作為sqlite欄名之語料(不含__proto__, 第三方限制②)
let ALL = DANGER.map(([, s]) => s)
let COLS = ALL.filter((s) => s !== '__proto__')
//cn, 欄名取用語料處: __proto__改以固定欄名(sqlite之第三方限制②)
let cn = (s) => (s === '__proto__' ? 'pk' : s)


//chk, 模型檔載入成功且未設定任何全域
function chk(m, label) {
    assert.ok(m.ok, `${label}: 載入失敗: ${m.err && m.err.message}`)
    assert.deepStrictEqual(m.newGlobals, [], `${label}: 模型檔之執行設定了全域(資料庫內之文字被當成程式執行)`)
}


//sub, 各案之獨立資料夾
function sub(name) {
    return path.join(dir, name)
}


describe('api-modelfile (R12 外來文字寫入模型檔: sqlite實檔 × 危險字串語料)', function() {
    //各案為sqlite實檔(最長約數百毫秒); 時限取20秒使「promise永不結束」類之缺陷現形為紅案
    this.timeout(20000)

    before(function() {
        fs.rmSync(dir, { recursive: true, force: true })
        fs.mkdirSync(dir, { recursive: true })
    })

    after(function() {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    })


    describe('T0 語料自檢', function() {
        it('T0 語料涵蓋: 引號跳出(單、雙、模板)、換行、U+2028/2029、__proto__、constructor; 且含全域旗標之負載確實出現', function() {
            assert.ok(ALL.length >= 45)
            // eslint-disable-next-line no-template-curly-in-string
            for (let s of ['o\'k', 'o"k', 'a\nb', 'a\u{2028}b', 'a\u{2029}b', '__proto__', 'constructor', '${globalThis.X=1}']) {
                assert.ok(ALL.includes(s), `語料缺 ${JSON.stringify(s)}`)
            }
            assert.ok(ALL.filter((s) => s.indexOf('globalThis.X=1') >= 0).length >= 6)
            assert.strictEqual(new Set(ALL).size, ALL.length, '語料重複')
        })

        it('T0 模型檔載入器有鑑別力: 把危險字串未經跳脫直接寫入單引號字串時, 載入失敗、設定全域X或內容不同(皆被抓到)', function() {
            //負向對照: 以未跳脫之串接組出模型檔, 載入器須能抓到(否則其餘案之綠燈無意義)
            let run = (s) => loadModel('module.exports = function(sequelize, DataTypes) {\n\treturn sequelize.define(\'' + s + '\', {}, {})\n}\n')
            for (let s of ['a\': (globalThis.X=1), \'b', 'a\');globalThis.X=1;(\'b', 'a\'+(globalThis.X=1)+\'b', 'a\nb', 'a\\\'b', 'o\'k']) {
                let m = run(s)
                let clean = m.ok && m.newGlobals.length === 0 && m.name === s
                assert.ok(!clean, `未抓到: ${JSON.stringify(s)}`)
            }
            //單引號跳出為表達式者確實執行(設定全域X), 證明旗標X可偵測到執行
            let m = run('a\'+(globalThis.X=1)+\'b')
            assert.ok(m.ok && m.newGlobals.includes('X'))
        })
    })


    describe('T1 表名站點(define、tableName、回傳之tables)', function() {
        it('T1 每個語料(不含反引號)為一張表: 模型檔載入成功、define名與tableName皆等於表名、tables與模型檔保有該名稱', async function() {
            let sqls = OK.map((s) => `CREATE TABLE ${qi(s)} (id INTEGER PRIMARY KEY, v TEXT)`)
            let r = await genText(AutoSequelize, sub('t1'), sqls)
            assert.strictEqual(r.err, null)
            assert.deepStrictEqual(Object.keys(r.text).sort(), [...OK].sort())
            assert.deepStrictEqual(Object.keys(r.tables).sort(), [...OK].sort())
            assert.strictEqual(Object.getPrototypeOf(r.tables), Object.prototype, 'tables之原型被表名汙染')
            assert.strictEqual(Object.getPrototypeOf(r.text), Object.prototype, 'text之原型被表名汙染')
            for (let s of OK) {
                let m = loadModel(own(r.text, s))
                chk(m, `表名 ${JSON.stringify(s)}`)
                assert.strictEqual(m.name, s)
                assert.strictEqual(m.opts.tableName, s)
                assert.deepStrictEqual(m.keys, ['id', 'v'])
                assert.ok(hasOwn(r.tables, s))
                assert.deepStrictEqual(Object.keys(own(r.tables, s)).sort(), ['id', 'v'])
                //tables之各表為一般賦值所得之屬性(可寫、可列舉、可設定; 使用端可照一般物件改動), 含名稱為__proto__、constructor者
                let dsc = Object.getOwnPropertyDescriptor(r.tables, s)
                assert.deepStrictEqual([dsc.writable, dsc.enumerable, dsc.configurable], [true, true, true], `tables之${JSON.stringify(s)}屬性描述`)
            }
        })

        it('T1 additional.name為true: singular與plural亦為原表名(不經正規化)', async function() {
            let sqls = OK.map((s) => `CREATE TABLE ${qi(s)} (id INTEGER PRIMARY KEY)`)
            let r = await genText(AutoSequelize, sub('t1n'), sqls, { additional: { name: true, timestamps: false } })
            assert.strictEqual(r.err, null)
            for (let s of OK) {
                let m = loadModel(own(r.text, s))
                chk(m, `name站點 ${JSON.stringify(s)}`)
                assert.strictEqual(m.opts.name.singular, s)
                assert.strictEqual(m.opts.name.plural, s)
                assert.strictEqual(m.opts.timestamps, false)
            }
        })

        it('T1b 表名含反引號(第三方sequelize之sqlite describeTable以反引號包表名而失敗): 整批reject(不寫任何檔、不成為程式碼), 非本套件之缺陷', async function() {
            for (let s of BT) {
                let r = await genText(AutoSequelize, sub('t1b'), [`CREATE TABLE ${qi(s)} (id INTEGER PRIMARY KEY)`])
                assert.ok(r.err, `表名 ${JSON.stringify(s)} 預期描述失敗`)
                assert.strictEqual(r.text, null)
            }
        })
    })


    describe('T2 欄名站點(屬性名、camelCase之field)', function() {
        it('T2 每個語料(含constructor、toString、反引號)為一個欄名: 模型檔保有該欄名為自有屬性, tables亦同; 型別與欄內容不被欄名影響', async function() {
            let cols = COLS.map((s) => `${qi(s)} TEXT`).join(', ')
            let r = await genText(AutoSequelize, sub('t2'), [`CREATE TABLE t (id INTEGER PRIMARY KEY, ${cols})`])
            assert.strictEqual(r.err, null)
            let m = loadModel(r.text.t)
            chk(m, '欄名')
            assert.deepStrictEqual([...m.keys].sort(), ['id', ...COLS].sort())
            let flds = own(r.tables, 't')
            assert.strictEqual(Object.getPrototypeOf(flds), Object.prototype, '欄位表之原型被欄名汙染')
            for (let s of COLS) {
                assert.ok(hasOwn(m.attrs, s), `模型檔缺欄 ${JSON.stringify(s)}`)
                assert.strictEqual(own(m.attrs, s).type, 'DataTypes.TEXT')
                assert.ok(hasOwn(flds, s), `tables缺欄 ${JSON.stringify(s)}`)
                assert.strictEqual(own(flds, s).type, 'TEXT')
            }
        })

        it('T2b 欄名為__proto__(第三方sequelize之sqlite describeTable限制②): 整批reject, 不產出模型檔文字', async function() {
            let r = await genText(AutoSequelize, sub('t2b'), ['CREATE TABLE t (id INTEGER PRIMARY KEY, "__proto__" TEXT)'])
            assert.ok(r.err, '預期描述失敗')
            assert.strictEqual(r.text, null)
        })

        it('T2 camelCase為true: 屬性名為轉換後之名, field為資料庫原欄名(逐字相同)', async function() {
            let sqls = COLS.map((s, i) => `CREATE TABLE ${qi('c' + i)} (id INTEGER PRIMARY KEY, ${qi(s)} TEXT)`)
            let r = await genText(AutoSequelize, sub('t2c'), sqls, { camelCase: true })
            assert.strictEqual(r.err, null)
            for (let [i, s] of COLS.entries()) {
                let m = loadModel(own(r.text, 'c' + i))
                chk(m, `camelCase欄 ${JSON.stringify(s)}`)
                let ck = _.camelCase(s)
                assert.ok(hasOwn(m.attrs, ck), `缺屬性 ${JSON.stringify(ck)}(來自 ${JSON.stringify(s)})`)
                assert.strictEqual(own(m.attrs, ck).field, s, `field須為資料庫原欄名 ${JSON.stringify(s)}`)
                assert.strictEqual(own(m.attrs, 'id').field, 'id')
            }
        })

        it('T2 camelCase為true且表名危險: define名為camelCase之表名, tableName為原表名', async function() {
            let sqls = OK.map((s) => `CREATE TABLE ${qi(s)} (id INTEGER PRIMARY KEY)`)
            let r = await genText(AutoSequelize, sub('t2t'), sqls, { camelCase: true })
            assert.strictEqual(r.err, null)
            for (let s of OK) {
                let m = loadModel(own(r.text, s))
                chk(m, `camelCase表 ${JSON.stringify(s)}`)
                assert.strictEqual(m.name, _.camelCase(s))
                assert.strictEqual(m.opts.tableName, s)
            }
        })
    })


    describe('T3 外鍵站點(來源表、來源欄、目標表、目標欄)', function() {
        it('T3 目標表名、目標欄名、來源欄名皆為同一語料(__proto__只作表名, 欄名見第三方限制②): references之model與key逐字相同, foreignKeys保有', async function() {
            let sqls = []
            for (let [i, s] of OK.entries()) {
                sqls.push(`CREATE TABLE ${qi(s)} (${qi(cn(s))} INTEGER PRIMARY KEY, z TEXT)`)
                sqls.push(`CREATE TABLE ${qi('c' + i)} (id INTEGER PRIMARY KEY, ${qi(cn(s))} INTEGER REFERENCES ${qi(s)}(${qi(cn(s))}))`)
            }
            let r = await genText(AutoSequelize, sub('t3'), sqls)
            assert.strictEqual(r.err, null)
            assert.strictEqual(Object.getPrototypeOf(r.foreignKeys), Object.prototype, 'foreignKeys之原型被表名汙染')
            for (let [i, s] of OK.entries()) {
                let m = loadModel(own(r.text, 'c' + i))
                chk(m, `外鍵 ${JSON.stringify(s)}`)
                let ref = own(m.attrs, cn(s)).references
                assert.ok(ref && typeof ref === 'object', `缺references ${JSON.stringify(s)}`)
                assert.strictEqual(ref.model, s)
                assert.strictEqual(ref.key, cn(s))
                let fk = own(own(r.foreignKeys, 'c' + i), cn(s))
                assert.strictEqual(fk.source_column, cn(s))
                assert.strictEqual(fk.target_table, s)
                assert.strictEqual(fk.target_column, cn(s))
                //目標表本身亦可載入
                chk(loadModel(own(r.text, s)), `目標表 ${JSON.stringify(s)}`)
            }
        })

        it('T3 來源表名為語料: 其外鍵欄之references指向固定目標表, foreignKeys以來源表名為鍵', async function() {
            let sqls = ['CREATE TABLE base (id INTEGER PRIMARY KEY)']
            for (let s of OK) {
                sqls.push(`CREATE TABLE ${qi(s)} (id INTEGER PRIMARY KEY, bid INTEGER REFERENCES base(id))`)
            }
            let r = await genText(AutoSequelize, sub('t3s'), sqls)
            assert.strictEqual(r.err, null)
            for (let s of OK) {
                let m = loadModel(own(r.text, s))
                chk(m, `來源表 ${JSON.stringify(s)}`)
                assert.strictEqual(m.name, s)
                assert.strictEqual(own(m.attrs, 'bid').references.model, 'base')
                assert.strictEqual(own(m.attrs, 'bid').references.key, 'id')
                assert.ok(hasOwn(r.foreignKeys, s), `foreignKeys缺來源表 ${JSON.stringify(s)}`)
                assert.strictEqual(own(own(r.foreignKeys, s), 'bid').source_table, s)
            }
        })

        it('T3 列舉表名含空白、連字號、點、引號、保留字(order)之外鍵: 外鍵查詢成功(PRAGMA引數經識別字跳脫)', async function() {
            let names = ['a b', 'a-b', 'a.b', 'o\'k', 'o"k', 'order', 'Nabc', 'a;b', 'a(b)c']
            let sqls = []
            for (let [i, s] of names.entries()) {
                sqls.push(`CREATE TABLE ${qi(s)} (id INTEGER PRIMARY KEY, pid INTEGER REFERENCES ${qi(s)}(id))`)
                sqls.push(`CREATE TABLE ${qi('k' + i)} (id INTEGER PRIMARY KEY, q INTEGER REFERENCES ${qi(s)}(id))`)
            }
            let r = await genText(AutoSequelize, sub('t3q'), sqls)
            assert.strictEqual(r.err, null)
            for (let [i, s] of names.entries()) {
                assert.strictEqual(own(own(r.foreignKeys, s), 'pid').target_table, s)
                assert.strictEqual(own(own(r.foreignKeys, 'k' + i), 'q').target_table, s)
            }
        })
    })


    describe('T4 型別站點(無法對應之型別字串)', function() {
        it('T4 宣告之型別為語料: 模型檔之type為資料庫原文之字串(PRAGMA table_info之type), 不成為程式碼', async function() {
            let sqls = [`CREATE TABLE ty (id INTEGER PRIMARY KEY, ${OK.map((s, i) => `c${i} ${qi(s)}`).join(', ')})`]
            let r = await genText(AutoSequelize, sub('t4'), sqls)
            assert.strictEqual(r.err, null)
            let m = loadModel(r.text.ty)
            chk(m, '型別')
            let info = await dbAll(r.db, 'PRAGMA table_info(ty)')
            let ty = new Map(info.map((x) => [x.name, x.type]))
            for (let i = 0; i < OK.length; i++) {
                let t = ty.get('c' + i)
                assert.strictEqual(typeof own(m.attrs, 'c' + i).type, 'string')
                assert.strictEqual(own(m.attrs, 'c' + i).type, t, `欄c${i}之型別須為資料庫原文(宣告 ${JSON.stringify(OK[i])})`)
            }
        })

        it('T4 一般型別對應不變: INTEGER、VARCHAR(20)、TEXT、DATETIME、BOOLEAN、FLOAT、DECIMAL(10,2)', async function() {
            let r = await genText(AutoSequelize, sub('t4o'), ['CREATE TABLE o (a INTEGER, b VARCHAR(20), c TEXT, d DATETIME, e BOOLEAN, f FLOAT, g DECIMAL(10,2), h BIGINT, i DATE)'])
            assert.strictEqual(r.err, null)
            let m = loadModel(r.text.o)
            chk(m, '一般型別')
            let t = Object.fromEntries(m.keys.map((k) => [k, own(m.attrs, k).type]))
            assert.deepStrictEqual(t, { a: 'DataTypes.INTEGER', b: 'DataTypes.STRING(20)', c: 'DataTypes.TEXT', d: 'DataTypes.DATE', e: 'DataTypes.BOOLEAN', f: 'DataTypes.FLOAT', g: 'DataTypes.DECIMAL(10,2)', h: 'DataTypes.BIGINT', i: 'DataTypes.DATEONLY' })
        })
    })


    describe('T5 預設值站點(sqlite)', function() {
        it('T5 預設值為語料之字串: 模型檔之defaultValue逐字等於建表時之文字(含單引號、反斜線、換行), 且為字串', async function() {
            let sqls = [`CREATE TABLE df (id INTEGER PRIMARY KEY, ${ALL.map((s, i) => `c${i} TEXT DEFAULT ${qs(s)}`).join(', ')})`]
            let r = await genText(AutoSequelize, sub('t5'), sqls)
            assert.strictEqual(r.err, null)
            let m = loadModel(r.text.df)
            chk(m, '預設值')
            for (let [i, s] of ALL.entries()) {
                let d = own(m.attrs, 'c' + i).defaultValue
                assert.strictEqual(typeof d, 'string', `欄c${i}之預設值須為字串(語料 ${JSON.stringify(s)})`)
                assert.strictEqual(d, s, `欄c${i}之預設值須逐字等於 ${JSON.stringify(s)}`)
            }
        })

        it('T5 引號包住之文字永遠是字串, 不論形狀像函數呼叫或日期關鍵字(旗標而非形狀): \'x()\'、\'CURRENT_TIMESTAMP\'、\'now()\'', async function() {
            let sqls = ['CREATE TABLE f (id INTEGER PRIMARY KEY, a TEXT DEFAULT \'x()\', b DATETIME DEFAULT \'CURRENT_TIMESTAMP\', c TEXT DEFAULT \'now()\', d TEXT DEFAULT \'a.b()\')']
            let r = await genText(AutoSequelize, sub('t5f'), sqls)
            assert.strictEqual(r.err, null)
            let m = loadModel(r.text.f)
            chk(m, '形狀像程式之預設值')
            assert.strictEqual(own(m.attrs, 'a').defaultValue, 'x()')
            assert.strictEqual(own(m.attrs, 'b').defaultValue, 'CURRENT_TIMESTAMP')
            assert.strictEqual(own(m.attrs, 'c').defaultValue, 'now()')
            assert.strictEqual(own(m.attrs, 'd').defaultValue, 'a.b()')
        })

        it('T5 未加引號之運算式預設值: 恰為識別字加()者為sequelize.fn, 日期型別之CURRENT_TIMESTAMP為sequelize.literal, 其餘運算式原文為字串', async function() {
            let sqls = ['CREATE TABLE e (id INTEGER PRIMARY KEY, a TEXT DEFAULT (abc()), b TEXT DEFAULT (datetime()), c DATETIME DEFAULT CURRENT_TIMESTAMP, d TEXT DEFAULT (abc(1)), e TEXT DEFAULT (datetime(\'now\')), f INTEGER DEFAULT 5, g TEXT DEFAULT (1+1))']
            let r = await genText(AutoSequelize, sub('t5e'), sqls)
            assert.strictEqual(r.err, null)
            let m = loadModel(r.text.e)
            chk(m, '運算式預設值')
            assert.deepStrictEqual(JSON.parse(JSON.stringify(own(m.attrs, 'a').defaultValue)), { fn: 'abc' })
            assert.deepStrictEqual(JSON.parse(JSON.stringify(own(m.attrs, 'b').defaultValue)), { fn: 'datetime' })
            assert.deepStrictEqual(JSON.parse(JSON.stringify(own(m.attrs, 'c').defaultValue)), { literal: 'CURRENT_TIMESTAMP' })
            assert.strictEqual(own(m.attrs, 'd').defaultValue, 'abc(1)')
            assert.strictEqual(own(m.attrs, 'e').defaultValue, 'datetime(\'now\')')
            assert.strictEqual(own(m.attrs, 'g').defaultValue, '1+1')
        })

        it('T5 DEFAULT NULL與無預設值之欄: 不寫出defaultValue(tables內為null); 數字預設值為其文字(同修前)', async function() {
            //describeTable對DEFAULT NULL給null、PRAGMA table_info之dflt_value為文字NULL: 不得因後者而把null改為文字'NULL'
            let sqls = ['CREATE TABLE n (id INTEGER PRIMARY KEY, a TEXT DEFAULT NULL, j TEXT, b INTEGER DEFAULT 5, h INTEGER DEFAULT -3)']
            let r = await genText(AutoSequelize, sub('t5n'), sqls)
            assert.strictEqual(r.err, null)
            let m = loadModel(r.text.n)
            chk(m, 'DEFAULT NULL')
            assert.ok(!hasOwn(own(m.attrs, 'a'), 'defaultValue'))
            assert.ok(!hasOwn(own(m.attrs, 'j'), 'defaultValue'))
            assert.strictEqual(own(m.attrs, 'b').defaultValue, '5')
            assert.strictEqual(own(m.attrs, 'h').defaultValue, '-3')
            assert.strictEqual(own(own(r.tables, 'n'), 'a').defaultValue, null)
        })

        it('T5 sqlite之預設值單引號還原(sequelize之describeTable刪去全部單引號): 取自PRAGMA table_info之原文', async function() {
            let sqls = ['CREATE TABLE q (id INTEGER PRIMARY KEY, a TEXT DEFAULT \'it\'\'s\', b TEXT DEFAULT \'\', c TEXT DEFAULT \'a\\b\', d TEXT DEFAULT \'\'\'\'\'\')']
            let r = await genText(AutoSequelize, sub('t5q'), sqls)
            assert.strictEqual(r.err, null)
            let m = loadModel(r.text.q)
            chk(m, '單引號預設值')
            assert.strictEqual(own(m.attrs, 'a').defaultValue, 'it\'s')
            assert.strictEqual(own(m.attrs, 'b').defaultValue, '')
            assert.strictEqual(own(m.attrs, 'c').defaultValue, 'a\\b')
            assert.strictEqual(own(m.attrs, 'd').defaultValue, '\'\'')
        })
    })


    describe('T6 additional選項(鍵與值)', function() {
        it('T6 additional之鍵與值皆為語料: 模型檔options保有該鍵(自有屬性)與逐字相同之字串值; 布林為布林', async function() {
            let additional = Object.fromEntries(ALL.map((s) => [s, s]))
            additional.freezeTableName = true
            additional.timestamps = false
            let r = await genText(AutoSequelize, sub('t6'), ['CREATE TABLE a (id INTEGER PRIMARY KEY)'], { additional })
            assert.strictEqual(r.err, null)
            let m = loadModel(r.text.a)
            chk(m, 'additional')
            for (let s of ALL) {
                assert.ok(hasOwn(m.opts, s), `options缺鍵 ${JSON.stringify(s)}`)
                assert.strictEqual(own(m.opts, s), s)
            }
            assert.strictEqual(m.opts.freezeTableName, true)
            assert.strictEqual(m.opts.timestamps, false)
            assert.strictEqual(m.opts.tableName, 'a')
        })
    })


    describe('T7 寫出檔案(檔名與整批拒絕)', function() {
        it('T7 每個語料各為一張表, 以WAutoSequelize寫檔: 為合法檔名者寫出且載入正確, 否則整批reject(固定訊息、不含表名、不建資料夾、不寫檔)', async function() {
            let phrase = 'invalid table name: not usable as a file name (1 of 1 tables, first at index 0), no model file written'
            let accepted = 0
            let rejected = 0
            for (let [i, s] of OK.entries()) {
                //每案獨立資料夾(上一案之連線關閉為非同步, Windows上其sqlite檔可能尚被占用)
                let g = await gen(sub('t7/' + i), [`CREATE TABLE ${qi(s)} (id INTEGER PRIMARY KEY, v TEXT)`])
                if (isFileName(s)) {
                    accepted++
                    assert.strictEqual(g.state, 'resolved', `${JSON.stringify(s)}: ${g.rej}`)
                    assert.deepStrictEqual(g.files, [`${s}.js`])
                    let m = g.models[`${s}.js`]
                    chk(m, `寫檔 ${JSON.stringify(s)}`)
                    assert.strictEqual(m.name, s)
                    assert.ok(hasOwn(g.res.tables, s))
                }
                else {
                    rejected++
                    assert.strictEqual(g.state, 'rejected', `${JSON.stringify(s)} 應因檔名無效而reject`)
                    assert.strictEqual(g.rej, phrase)
                    assert.deepStrictEqual(g.files, [])
                    assert.ok(!fs.existsSync(g.md), '檔名檢查須先於建立資料夾')
                }
            }
            assert.ok(accepted > 0)
            console.log(`        (本平台合法檔名 ${accepted} 筆, 無效 ${rejected} 筆)`)
        })

        it('T7 任何平台皆無效之檔名(a/b、..、.): 整批reject, 訊息固定且不含表名', async function() {
            for (let [i, s] of ['a/b', '..', '.'].entries()) {
                let g = await gen(sub('t7b/' + i), [`CREATE TABLE ${qi(s)} (id INTEGER PRIMARY KEY)`])
                assert.strictEqual(g.state, 'rejected')
                assert.strictEqual(g.rej, 'invalid table name: not usable as a file name (1 of 1 tables, first at index 0), no model file written')
                assert.ok(!fs.existsSync(g.md))
            }
        })

        it('T7 多張表中有無效者: 整批不寫(含合法者), 訊息只有序號與筆數, 不含表名', async function() {
            let g = await gen(sub('t7c'), ['CREATE TABLE good1 (id INTEGER PRIMARY KEY)', 'CREATE TABLE "a/b" (id INTEGER PRIMARY KEY)', 'CREATE TABLE good2 (id INTEGER PRIMARY KEY)'])
            assert.strictEqual(g.state, 'rejected')
            //序號為表名依字碼次序排列後之位置(R18): a/b、good1、good2
            assert.strictEqual(g.rej, 'invalid table name: not usable as a file name (1 of 3 tables, first at index 0), no model file written')
            assert.ok(!g.rej.includes('a/b'))
            assert.deepStrictEqual(g.files, [])
            assert.ok(!fs.existsSync(g.md))

            let g2 = await gen(sub('t7c2'), ['CREATE TABLE "a/b" (id INTEGER PRIMARY KEY)', 'CREATE TABLE ".." (id INTEGER PRIMARY KEY)', 'CREATE TABLE ok1 (id INTEGER PRIMARY KEY)'])
            assert.strictEqual(g2.state, 'rejected')
            assert.match(g2.rej, /\(2 of 3 tables, first at index 0\)/)
            assert.ok(!fs.existsSync(g2.md))

            let g3 = await gen(sub('t7c3'), ['CREATE TABLE "z/b" (id INTEGER PRIMARY KEY)', 'CREATE TABLE ok2 (id INTEGER PRIMARY KEY)', 'CREATE TABLE ok1 (id INTEGER PRIMARY KEY)'])
            assert.strictEqual(g3.state, 'rejected')
            assert.match(g3.rej, /\(1 of 3 tables, first at index 2\)/)
        })

        it('T7 directory為空(不寫檔): 不做檔名檢查, 回傳tables含無法作為檔名之表名', async function() {
            let g = await gen(sub('t7d'), ['CREATE TABLE "a/b" (id INTEGER PRIMARY KEY)', 'CREATE TABLE ok1 (id INTEGER PRIMARY KEY)'], { directory: '' })
            assert.strictEqual(g.state, 'resolved')
            assert.deepStrictEqual(Object.keys(g.res.tables).sort(), ['a/b', 'ok1'])
            assert.ok(!fs.existsSync(g.md), '未給directory不建資料夾')
        })

        it('T7 camelCaseForFileName(AutoSequelize之選項, WAutoSequelize未開放): 檔名檢查取實際檔名(轉換後), a/b轉為aB可寫出, 轉換後為空者(___)整批reject', async function() {
            let md = path.join(sub('t7e'), 'models')
            let r = await genText(AutoSequelize, sub('t7e'), ['CREATE TABLE "a/b" (id INTEGER PRIMARY KEY)'], { directory: md, camelCaseForFileName: true }, (n) => isFileName(n))
            assert.ok(!r.err, String(r.err && r.err.message))
            assert.deepStrictEqual(fs.readdirSync(md), ['aB.js'])
            let m = loadModel(fs.readFileSync(path.join(md, 'aB.js'), 'utf8'))
            chk(m, 'camelCaseForFileName')
            assert.strictEqual(m.name, 'a/b')
            assert.strictEqual(m.opts.tableName, 'a/b')

            let md2 = path.join(sub('t7f'), 'models')
            let r2 = await genText(AutoSequelize, sub('t7f'), ['CREATE TABLE "___" (id INTEGER PRIMARY KEY)'], { directory: md2, camelCaseForFileName: true }, (n) => isFileName(n))
            assert.ok(r2.err instanceof AutoSequelize.FixedMsg)
            assert.strictEqual(r2.err.message, 'invalid table name: not usable as a file name (1 of 1 tables, first at index 0), no model file written')
            assert.ok(!fs.existsSync(md2))
        })

        it('T7 AutoSequelize未注入isFileName時寫檔一律拒絕(fail-closed), 不建資料夾', async function() {
            let md = path.join(sub('t7h'), 'models')
            let r = await genText(AutoSequelize, sub('t7h'), ['CREATE TABLE ok1 (id INTEGER PRIMARY KEY)'], { directory: md }, null)
            assert.ok(r.err instanceof AutoSequelize.FixedMsg)
            assert.ok(!fs.existsSync(md))
        })

        it('T7 寫出之檔案位於輸出資料夾內, 且檔案清單只含各表之模型檔(無輸出資料夾外之檔)', async function() {
            let g = await gen(sub('t7g'), ['CREATE TABLE u1 (id INTEGER PRIMARY KEY)', 'CREATE TABLE u2 (id INTEGER PRIMARY KEY)'])
            assert.strictEqual(g.state, 'resolved')
            assert.deepStrictEqual(g.files, ['u1.js', 'u2.js'])
            assert.deepStrictEqual(fs.readdirSync(sub('t7g')).sort(), ['a.sqlite', 'models'])
        })
    })
})
