import fs from 'fs'
import path from 'path'
import assert from 'assert'
import Sequelize from 'sequelize'
import isFileName from 'wsemi/src/isFileName.mjs'
import AutoSequelize from '../src/auto-sequelize.js'
import dialects from '../src/dialects.js'
import tsHelper from '../src/ts-helper.js'
import { loadModel } from './tools/modelVm.mjs'
import { DANGER } from './tools/dangerStrs.mjs'


//rulebook R12: 其餘方言(mysql、mariadb、postgres、mssql)之外來文字寫入模型檔與SQL; 不需驅動與資料庫:
//以sqlite實例覆寫dialect、queryInterface.describeTable與showAllTables、query(同api-reject之R10), 回傳各方言describeTable之形狀;
//SQL字串逐字斷言(各方言之跳脫規則), 模型檔以vm載入並斷言內容與輸入逐字相同、未設定全域

let hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k)
let own = (o, k) => (hasOwn(o, k) ? o[k] : undefined)
let ALL = DANGER.map(([, s]) => s)

//RAW, 模型檔內不得出現之原始字元(資料帶入之控制字元、行終止字元、雙向控制字元; 結構用之換行與Tab除外)
// eslint-disable-next-line no-control-regex
let RAW = /[\u{0}-\u{8}\u{b}-\u{1f}\u{7f}-\u{9f}\u{2028}\u{2029}\u{202a}-\u{202e}\u{2066}-\u{2069}]/u

//其他無法存入sqlite、僅能由注入之describeTable給出之文字: NUL與單獨之代理字元
let EXTRA = ['a\u{0}b', 'a\u{0}', 'a\u{d800}b', 'a\u{dc00}', '\u{d83d}', 'a\u{1f600}b']


//mk, 以第三方describeTable之累積方式(o[k]=v)組出欄位物件: k為__proto__者設定原型而非自有屬性
function mk(entries) {
    let o = {}
    for (let [k, v] of entries) {
        o[k] = v
    }
    return o
}


//col, 一個欄位描述(各方言describeTable之共同形狀)
function col(type, extra = {}) {
    return { type, allowNull: true, defaultValue: null, primaryKey: false, ...extra }
}


//inject, 以注入之回傳值跑AutoSequelize.run(directory為空, 回傳各表文字): 回傳{ err, text, tables, foreignKeys, sqls }
//tables: showAllTables之回傳(mssql為[{ tableName }]); desc: 表名 → describeTable之回傳; onQuery(sql): 外鍵與建表清單查詢之回傳值
function inject({ dialect, tables, desc, onQuery = () => [], opt = {}, db = 'db1' }) {
    let seq = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false })
    seq.options.dialect = dialect
    seq.config.database = db
    let auto = new AutoSequelize(seq, null, null, { dialect, directory: '', ...opt }, () => {}, null)
    let sqls = []
    auto.queryInterface.showAllTables = () => Promise.resolve(tables)
    auto.queryInterface.describeTable = (t) => Promise.resolve(desc instanceof Map ? desc.get(t) : own(desc, t))
    seq.query = (sql) => {
        sqls.push(sql)
        return Promise.resolve(onQuery(sql))
    }
    return new Promise((resolve) => {
        auto.run((err, text) => resolve({ err: err || null, text, tables: auto.tables, foreignKeys: auto.foreignKeys, sqls }))
    })
}


//one, 單一表t之單一欄c注入並載入模型檔
async function one(dialect, field, ex = {}) {
    let tables = dialect === 'mssql' ? [{ tableName: 't' }] : ['t']
    let r = await inject({ dialect, tables, desc: { t: mk([['c', field]]) }, ...ex })
    assert.strictEqual(r.err, null, String(r.err && r.err.message))
    let m = loadModel(r.text.t)
    assert.ok(m.ok, `載入失敗: ${m.err && m.err.message}`)
    assert.deepStrictEqual(m.newGlobals, [], '模型檔之執行設定了全域')
    assert.ok(!RAW.test(r.text.t), '模型檔含資料帶入之原始控制或行終止字元')
    return { r, m, c: own(m.attrs, 'c') }
}


//fixed, 未受外來文字影響之JSON化(token物件轉字串用)
let fix = (v) => JSON.parse(JSON.stringify(v))


describe('unit-modelfile (R12 其餘方言: 描述表之注入與SQL逐字)', function() {
    //各案皆為記憶體內之注入(毫秒級); 時限取20秒使run之callback不被呼叫之缺陷現形為紅案
    this.timeout(20000)

    describe('U1 ENUM值', function() {
        it('U1 mysql之ENUM(\'a\',\'b\')型別字串: 值各自為字串字面值(含單引號、反斜線、換行、引號跳出之文字)', async function() {
            //mysql型別字串內之值: 單引號以''、反斜線以\\表示
            let enc = (v) => '\'' + v.replace(/\\/g, '\\\\').replace(/'/g, '\'\'') + '\''
            let vals = [...ALL, ...EXTRA]
            let { c } = await one('mysql', col(`ENUM(${vals.map(enc).join(',')})`))
            assert.strictEqual(c.type, 'DataTypes.ENUM(' + vals.map((v) => JSON.stringify(v)).join(',') + ')')
        })

        it('U1 mysql之ENUM型別字串含NUL與換行之值(以\\0、\\n表示): 還原為實際字元後再寫為字面值', async function() {
            let { c } = await one('mysql', col('ENUM(\'a\\0b\',\'x\\ny\',\'it\'\'s\')'))
            assert.strictEqual(c.type, 'DataTypes.ENUM(' + ['a\u{0}b', 'x\ny', 'it\'s'].map((v) => JSON.stringify(v)).join(',') + ')')
        })

        it('U1 mysql之ENUM無法解析(缺結尾引號、值間無逗號): 視為無法對應之型別字串, 原文為字串, 不成為程式碼', async function() {
            for (let t of ['ENUM(\'a', 'ENUM(\'a\' \'b\')', 'ENUM(a,b)', 'ENUM(\'a\',)', 'ENUM(\'a\')x', 'ENUM(\'a\'\');globalThis.X=1;(\'b\')']) {
                let { c } = await one('mysql', col(t))
                assert.strictEqual(typeof c.type, 'string', t)
            }
            let { c } = await one('mysql', col('ENUM(\'a\')x'))
            assert.strictEqual(c.type, 'ENUM(\'a\')x')
        })

        it('U1 mysql之空ENUM()與一般ENUM: 空者為ENUM()無值, 一般者逐值', async function() {
            let a = await one('mysql', col('ENUM()'))
            assert.strictEqual(a.c.type, 'DataTypes.ENUM()')
            let b = await one('mysql', col('ENUM(\'a\',\'b\')'))
            assert.strictEqual(b.c.type, 'DataTypes.ENUM("a","b")')
        })

        it('U1 postgres之USER-DEFINED加special(列舉值陣列): 值各自為字串字面值(含NUL、單獨代理字元、換行、引號跳出)', async function() {
            let vals = [...ALL, ...EXTRA]
            let { c, r } = await one('postgres', col('USER-DEFINED', { special: vals }))
            assert.strictEqual(c.type, 'DataTypes.ENUM(' + vals.map((v) => JSON.stringify(v)).join(',') + ')')
            assert.ok(!hasOwn(c, 'special'), 'special不寫入模型檔')
            //回傳之tables內之型別為寫入之ENUM寫法(字串)
            assert.strictEqual(typeof own(own(r.tables, 't'), 'c').type, 'string')
        })

        it('U1 postgres之USER-DEFINED但special不是陣列: 視為一般型別字串(USER-DEFINED為字串)', async function() {
            let { c } = await one('postgres', col('USER-DEFINED', { special: 'x' }))
            assert.strictEqual(c.type, 'USER-DEFINED')
        })
    })


    describe('U2 註解與其他屬性', function() {
        it('U2 comment為任意文字: 逐字為字串, 不經型別對應(json settings、integer、varchar(10) name、text不被當成型別)', async function() {
            for (let d of ['mysql', 'mariadb', 'mssql']) {
                for (let s of ['json settings', 'integer', 'varchar(10) name', 'text', 'date', 'boolean', 'ENUM(\'a\')', ...ALL, ...EXTRA]) {
                    let { c } = await one(d, col('VARCHAR(10)', { comment: s }))
                    assert.strictEqual(c.comment, s, `${d} 註解 ${JSON.stringify(s)}`)
                }
            }
        })

        it('U2 comment為空字串: 為空字串(不省略), 非字串之其他屬性值為其字串化(autoIncrement為"true")', async function() {
            let { c } = await one('mysql', col('INT(11)', { comment: '', autoIncrement: true }))
            assert.strictEqual(c.comment, '')
            assert.strictEqual(c.autoIncrement, 'true')
        })

        it('U2 欄位描述之屬性名為任意文字(第三方describeTable額外給之鍵, 含__proto__): 逐字為模型檔之自有屬性名, 值為字串, 不成為程式碼', async function() {
            for (let s of [...ALL, ...EXTRA]) {
                //以計算鍵給出自有屬性(__proto__亦為自有屬性)
                let { c } = await one('mysql', col('INT(11)', { [s]: 'v' }))
                assert.ok(hasOwn(c, s), `缺屬性 ${JSON.stringify(s)}`)
                assert.strictEqual(c[s], 'v', JSON.stringify(s))
            }
        })

        it('U2 allowNull之值: 布林為true/false, 非布林者(如第三方給字串YES、NaN、含引號跳出之文字)為字串字面值, 不成為程式碼', async function() {
            for (let [v, exp] of [[true, true], [false, false], [null, null], [1, 1], ['YES', 'YES'], [NaN, 'NaN'], ['a\'+(globalThis.X=1)+\'', 'a\'+(globalThis.X=1)+\''], ['a\nb', 'a\nb']]) {
                let { c } = await one('mysql', col('INT(11)', { allowNull: v }))
                assert.strictEqual(c.allowNull, exp, String(v))
            }
        })
    })


    describe('U3 預設值', function() {
        it('U3 一般文字之預設值(四種方言): 逐字為字串(含引號跳出、換行、NUL、單獨代理字元), 不經SQL跳脫、不削引號', async function() {
            for (let d of ['mysql', 'mariadb', 'postgres', 'mssql']) {
                for (let s of [...ALL, ...EXTRA]) {
                    //N起首之文字(如Nabc)不是mssql之N'...'
                    let { c } = await one(d, col('VARCHAR(255)', { defaultValue: s }))
                    assert.strictEqual(typeof c.defaultValue, 'string', `${d} ${JSON.stringify(s)}`)
                    assert.strictEqual(c.defaultValue, s, `${d} 預設值 ${JSON.stringify(s)}`)
                }
            }
        })

        it('U3 以引號或N起首之文字不被削去: "quoted"、\'quoted\'、Nabc、N\'x\'(非mssql)原樣', async function() {
            for (let d of ['mysql', 'postgres']) {
                for (let s of ['"quoted"', '\'quoted\'', 'Nabc', 'N\'x\'', 'NNN']) {
                    let { c } = await one(d, col('VARCHAR(255)', { defaultValue: s }))
                    assert.strictEqual(c.defaultValue, s, `${d} ${s}`)
                }
            }
        })

        it('U3 mssql之N\'...\'字串字面值: 取其內容(單引號以\'\'表示)', async function() {
            for (let [inp, exp] of [['N\'abc\'', 'abc'], ['N\'it\'\'s\'', 'it\'s'], ['N\'\'', ''], ['N\'使用者\'', '使用者'], ['N\'a\\b\'', 'a\\b']]) {
                let { c } = await one('mssql', col('NVARCHAR(50)', { defaultValue: inp }))
                assert.strictEqual(c.defaultValue, exp, inp)
            }
        })

        it('U3 識別字加()為sequelize.fn(含點之名), 其餘形狀(有引數、有空白、前後有文字)皆為字串', async function() {
            for (let d of ['mysql', 'postgres', 'mssql']) {
                for (let [inp, exp] of [['uuid()', { fn: 'uuid' }], ['public.now()', { fn: 'public.now' }], ['_f$1()', { fn: '_f$1' }]]) {
                    let { c } = await one(d, col('VARCHAR(36)', { defaultValue: inp }))
                    assert.deepStrictEqual(fix(c.defaultValue), exp, `${d} ${inp}`)
                }
                for (let inp of ['x(y)', 'x( )', 'x ()', ' x()', 'x()y', '()', '1x()', 'x().y()', 'x(\'a\')', 'a\'+(globalThis.X=1)+\'()', 'x();globalThis.X=1;y()', 'x()\n',
                    //形如sequelize.fn/literal之呼叫式文字: 只是文字(不依字串形狀當成程式碼)
                    'sequelize.fn(\'now\')', 'sequelize.literal(\'CURRENT_TIMESTAMP\')', 'sequelize.fn(\'a\', 1)', 'sequelize.literal("1")']) {
                    let { c } = await one(d, col('VARCHAR(36)', { defaultValue: inp }))
                    assert.strictEqual(c.defaultValue, inp, `${d} ${JSON.stringify(inp)}`)
                }
            }
        })

        it('U3 日期型別之固定關鍵字為sequelize.literal(不分大小寫), 非日期型別或其他文字為字串', async function() {
            for (let kw of ['CURRENT_TIMESTAMP', 'current_timestamp', 'CURRENT_DATE', 'CURRENT_TIME', 'LOCALTIME', 'LOCALTIMESTAMP']) {
                let a = await one('mysql', col('DATETIME', { defaultValue: kw }))
                assert.deepStrictEqual(fix(a.c.defaultValue), { literal: kw }, kw)
                let b = await one('postgres', col('timestamp with time zone', { defaultValue: kw }))
                assert.deepStrictEqual(fix(b.c.defaultValue), { literal: kw }, kw)
                let c = await one('mysql', col('VARCHAR(20)', { defaultValue: kw }))
                assert.strictEqual(c.c.defaultValue, kw, `非日期型別 ${kw}`)
            }
            let d = await one('mysql', col('DATETIME', { defaultValue: '0000-00-00 00:00:00' }))
            assert.strictEqual(d.c.defaultValue, '0000-00-00 00:00:00')
        })

        it('U3 非字串之預設值: 數字、布林為字面值, null不寫出defaultValue', async function() {
            for (let [v, exp] of [[0, 0], [5, 5], [-1.5, -1.5], [true, true], [false, false]]) {
                let { c } = await one('mysql', col('INT(11)', { defaultValue: v }))
                assert.strictEqual(c.defaultValue, exp, String(v))
            }
            let { c } = await one('mysql', col('INT(11)', { defaultValue: null }))
            assert.ok(!hasOwn(c, 'defaultValue'))
            let e = await one('mysql', col('VARCHAR(5)', { defaultValue: '' }))
            assert.strictEqual(e.c.defaultValue, '')
        })

        it('U3 非有限數字與非基本型別之預設值(僅第三方describeTable可能給出): 為其字串化之字串字面值, 不成為程式碼', async function() {
            for (let [v, exp] of [[NaN, 'NaN'], [Infinity, 'Infinity'], [-Infinity, '-Infinity'], [12n, '12'], [[1, 2], '1,2'], [{ a: 1 }, '[object Object]']]) {
                let { c } = await one('mysql', col('INT(11)', { defaultValue: v }))
                assert.strictEqual(typeof c.defaultValue, 'string', String(v))
                assert.strictEqual(c.defaultValue, exp, String(v))
            }
            //-0為數字0
            let { c } = await one('mysql', col('INT(11)', { defaultValue: -0 }))
            assert.ok(Object.is(c.defaultValue, 0))
        })

        it('U3 bit: mysql之bit(1)(b\'1\'為1, 其餘為0)與mssql之bit(((1))為1, 其餘為0)之預設值寫為字串1或0, 型別為BOOLEAN', async function() {
            for (let [inp, exp] of [['b\'1\'', '1'], ['b\'0\'', '0'], ['x', '0']]) {
                let { c } = await one('mysql', col('bit(1)', { defaultValue: inp }))
                assert.strictEqual(c.defaultValue, exp, inp)
                assert.strictEqual(c.type, 'DataTypes.BOOLEAN')
            }
            for (let [inp, exp] of [['((1))', '1'], ['((0))', '0'], ['(1)', '0']]) {
                let { c } = await one('mssql', col('bit', { defaultValue: inp }))
                assert.strictEqual(c.defaultValue, exp, inp)
                assert.strictEqual(c.type, 'DataTypes.BOOLEAN')
            }
        })

        it('U3 mssql之(newid())不寫出defaultValue(UUID欄), 其餘mssql預設值照常', async function() {
            let a = await one('mssql', col('uniqueidentifier', { defaultValue: '(newid())' }))
            assert.ok(!hasOwn(a.c, 'defaultValue'))
            let b = await one('mssql', col('nvarchar(10)', { defaultValue: '(abc)' }))
            assert.strictEqual(b.c.defaultValue, '(abc)')
        })
    })


    describe('U4 無法對應之型別', function() {
        it('U4 型別為任意文字(含引號跳出、換行、NUL、單獨代理字元): 模型檔之type為逐字相同之字串(雙引號字串), 不成為程式碼', async function() {
            for (let d of ['mysql', 'postgres', 'mssql']) {
                for (let s of [...ALL, ...EXTRA]) {
                    //不屬型別對應表之文字才驗字串(對應表命中者另案)
                    let { c } = await one(d, col(s))
                    assert.strictEqual(c.type, s, `${d} 型別 ${JSON.stringify(s)}`)
                }
            }
        })

        it('U4 型別為空字串或未給: 空字串為"", 型別對應表命中者為DataTypes(長度只取(數字))', async function() {
            let a = await one('mysql', col(''))
            assert.strictEqual(a.c.type, '')
            let b = await one('mysql', col('VARCHAR(20)'))
            assert.strictEqual(b.c.type, 'DataTypes.STRING(20)')
            let c = await one('mysql', col('int(11) unsigned zerofill'))
            assert.strictEqual(c.c.type, 'DataTypes.INTEGER(11).UNSIGNED.ZEROFILL')
            //長度只取(純數字)之括號(同修前), 其餘文字不帶入(不成為程式碼)
            let d = await one('mysql', col('varchar(1);globalThis.X=1;(2)'))
            assert.strictEqual(d.c.type, 'DataTypes.STRING(1)')
            let d2 = await one('mysql', col('varchar(a);globalThis.X=1;'))
            assert.strictEqual(d2.c.type, 'DataTypes.STRING')
            let e = await one('mysql', col('varchar(10) \'x\''))
            assert.strictEqual(e.c.type, 'DataTypes.STRING(10)')
        })

        it('U4 型別字串之長度括號(整數類與char類亦同): 只取(數字), 括號內為其他文字者無長度, 不成為程式碼', async function() {
            for (let [fam, dt] of [['int', 'INTEGER'], ['smallint', 'INTEGER'], ['mediumint', 'INTEGER'], ['tinyint', 'INTEGER'], ['varchar', 'STRING'], ['char', 'CHAR']]) {
                for (let [suffix, len] of [['(7)', '(7)'], ['(a)', ''], ['(a);globalThis.X=1;', ''], ['(1);globalThis.X=1;(2)', '(1)'], ['(a\'+(globalThis.X=1)+\')', ''], ['(1 2)', ''], ['()', '']]) {
                    let { c } = await one('mysql', col(fam + suffix))
                    assert.strictEqual(c.type, `DataTypes.${dt}${len}`, fam + suffix)
                }
            }
            let u = await one('mysql', col('int(a);globalThis.X=1; unsigned zerofill'))
            assert.strictEqual(u.c.type, 'DataTypes.INTEGER.UNSIGNED.ZEROFILL')
        })
    })


    describe('U5 名稱(表名、欄名、外鍵)', function() {
        it('U5 表名與欄名為任意文字(含NUL、單獨代理字元), 非sqlite方言: 模型檔保有, tables保有, 外鍵之references逐字相同', async function() {
            for (let d of ['mysql', 'postgres', 'mssql']) {
                let names = [...new Set([...ALL, ...EXTRA])]
                let tables = d === 'mssql' ? names.map((tableName) => ({ tableName })) : names
                //每張表有id與一個欄名同表名之欄
                let desc = new Map()
                for (let s of names) {
                    desc.set(s, mk([['id', col('INT(11)', { primaryKey: true })], [s, col('INT(11)')]]))
                }
                let r = await inject({ dialect: d, tables, desc })
                assert.strictEqual(r.err, null, String(r.err && r.err.message))
                assert.deepStrictEqual(Object.keys(r.tables).sort(), [...names].sort())
                assert.strictEqual(Object.getPrototypeOf(r.tables), Object.prototype)
                for (let s of names) {
                    let code = own(r.text, s)
                    assert.ok(!RAW.test(code), `${d} ${JSON.stringify(s)}含原始危險字元`)
                    let m = loadModel(code)
                    assert.ok(m.ok, `${d} ${JSON.stringify(s)}: ${m.err && m.err.message}`)
                    assert.deepStrictEqual(m.newGlobals, [], `${d} ${JSON.stringify(s)}`)
                    assert.strictEqual(m.name, s)
                    assert.strictEqual(m.opts.tableName, s)
                    assert.ok(hasOwn(m.attrs, s), `${d} 缺欄 ${JSON.stringify(s)}`)
                }
            }
        })

        it('U5 欄名為__proto__(第三方describeTable以result[欄名]=描述累積而改了原型): 本套件還原, 模型檔(計算鍵)與tables皆有該欄, 原型不被汙染', async function() {
            for (let d of ['mysql', 'postgres', 'mssql']) {
                let tables = d === 'mssql' ? [{ tableName: 't' }] : ['t']
                let desc = { t: mk([['id', col('INT(11)', { primaryKey: true })], ['__proto__', col('VARCHAR(10)', { comment: 'p' })], ['constructor', col('TEXT')], ['toString', col('TEXT')]]) }
                let r = await inject({ dialect: d, tables, desc })
                assert.strictEqual(r.err, null)
                let m = loadModel(r.text.t)
                assert.ok(m.ok, String(m.err && m.err.message))
                assert.deepStrictEqual(m.newGlobals, [])
                assert.deepStrictEqual([...m.keys].sort(), ['__proto__', 'constructor', 'id', 'toString'])
                assert.ok(r.text.t.indexOf('[\'__proto__\']') >= 0, '__proto__須為計算鍵')
                assert.strictEqual(own(m.attrs, '__proto__').type, 'DataTypes.STRING(10)')
                assert.strictEqual(own(m.attrs, '__proto__').comment, 'p')
                let f = own(r.tables, 't')
                assert.deepStrictEqual(Object.keys(f).sort(), ['__proto__', 'constructor', 'id', 'toString'])
                assert.strictEqual(Object.getPrototypeOf(f), Object.prototype)
                assert.strictEqual(({}).type, undefined, 'Object.prototype被汙染')
            }
        })

        it('U5 外鍵之來源欄與目標表、目標欄為__proto__或任意文字(mysql形狀): references逐字相同, foreignKeys保有', async function() {
            let names = ['__proto__', 'constructor', 'o\'k', 'a\\b', 'a\nb', 'a\u{0}b', 'a\u{d800}b', 'a\': (globalThis.X=1), \'b']
            let tables = ['t', ...names]
            let desc = new Map([['t', mk([['id', col('INT(11)', { primaryKey: true })], ...names.map((n) => [n, col('INT(11)')])])]])
            for (let n of names) {
                desc.set(n, mk([['id', col('INT(11)', { primaryKey: true })]]))
            }
            let r = await inject({
                dialect: 'mysql',
                tables,
                desc,
                onQuery: (sql) => {
                    if (sql.indexOf('K.TABLE_NAME = \'t\'') >= 0) {
                        return names.map((n) => ({ constraint_name: 'fk', source_column: n, target_table: n, target_column: n, extra: '', column_key: '' }))
                    }
                    return []
                },
            })
            assert.strictEqual(r.err, null, String(r.err && r.err.message))
            let m = loadModel(r.text.t)
            assert.ok(m.ok, String(m.err && m.err.message))
            assert.deepStrictEqual(m.newGlobals, [])
            for (let n of names) {
                let ref = own(own(m.attrs, n), 'references')
                assert.ok(ref && typeof ref === 'object', `缺references ${JSON.stringify(n)}`)
                assert.strictEqual(ref.model, n)
                assert.strictEqual(ref.key, n)
                let fk = own(own(r.foreignKeys, 't'), n)
                assert.strictEqual(fk.source_column, n)
                assert.strictEqual(fk.target_table, n)
            }
            assert.strictEqual(Object.getPrototypeOf(r.foreignKeys), Object.prototype)
            assert.strictEqual(Object.getPrototypeOf(own(r.foreignKeys, 't')), Object.prototype)
        })
    })


    describe('U6 外鍵與建表清單之SQL(逐字)', function() {
        //fkSql, 取得該方言對表名、資料庫名產生之外鍵查詢(經注入之路徑, 與實際執行之SQL同一份)
        async function fkSql(dialect, table, db) {
            let tables = dialect === 'mssql' ? [{ tableName: table }] : [table]
            let r = await inject({ dialect, tables, desc: { [table]: mk([['id', col('INT')]]) }, db })
            assert.strictEqual(r.err, null)
            assert.strictEqual(r.sqls.length, 1)
            return r.sqls[0]
        }

        it('U6 sqlite: 一般名稱為原樣(PRAGMA foreign_key_list(users);), 含空白、連字號、點、引號或為保留字者以雙引號識別字(內含之雙引號加倍)', async function() {
            for (let [t, exp] of [['users', 'PRAGMA foreign_key_list(users);'], ['a b', 'PRAGMA foreign_key_list("a b");'], ['a-b', 'PRAGMA foreign_key_list("a-b");'], ['a.b', 'PRAGMA foreign_key_list("a.b");'], ['o\'k', 'PRAGMA foreign_key_list("o\'k");'], ['o"k', 'PRAGMA foreign_key_list("o""k");'], ['order', 'PRAGMA foreign_key_list("order");'], ['ORDER', 'PRAGMA foreign_key_list("ORDER");'], ['1abc', 'PRAGMA foreign_key_list("1abc");'], ['使用者', 'PRAGMA foreign_key_list(使用者);'], ['使用者表2', 'PRAGMA foreign_key_list(使用者表2);'], ['a\u{2028}b', 'PRAGMA foreign_key_list("a\u{2028}b");'], ['a\u{0}b', 'PRAGMA foreign_key_list("a\u{0}b");'], ['a);DROP TABLE x;--', 'PRAGMA foreign_key_list("a);DROP TABLE x;--");'], ['', 'PRAGMA foreign_key_list("");']]) {
                let r = await inject({ dialect: 'sqlite', tables: [t], desc: { [t]: mk([['id', col('INTEGER')]]) } })
                assert.strictEqual(r.err, null, t)
                //sqlite方言之描述表走PRAGMA table_info(需真實連線), 此處只取外鍵查詢(第一筆)
                assert.strictEqual(r.sqls[0], exp, t)
            }
        })

        it('U6 mysql與mariadb: 表名與資料庫名為字串字面值(單引號、雙引號、反斜線、換行、NUL皆跳脫), 逐字', async function() {
            for (let dialect of ['mysql', 'mariadb']) {
                for (let [t, d, et, ed] of [
                    ['users', 'db1', '\'users\'', '\'db1\''],
                    ['o\'k', 'd\'b', '\'o\\\'k\'', '\'d\\\'b\''],
                    ['o"k', 'd"b', '\'o\\"k\'', '\'d\\"b\''],
                    ['a\\b', 'a\\b', '\'a\\\\b\'', '\'a\\\\b\''],
                    ['a\nb', 'a\rb', '\'a\\nb\'', '\'a\\rb\''],
                    ['a\u{0}b', 'a\tb', '\'a\\0b\'', '\'a\\tb\''],
                    ['x\' OR \'1\'=\'1', 'x\' OR \'1\'=\'1', '\'x\\\' OR \\\'1\\\'=\\\'1\'', '\'x\\\' OR \\\'1\\\'=\\\'1\''],
                    ['a b', 'a-b', '\'a b\'', '\'a-b\''],
                    ['使用者', '資料庫', '\'使用者\'', '\'資料庫\''],
                ]) {
                    let sql = await fkSql(dialect, t, d)
                    //WHERE之後只有「表名條件」與「資料庫名條件」(其間為續行之空白), 兩個字面值逐字相同
                    let w = sql.slice(sql.indexOf('K.TABLE_NAME = '))
                    let m = /^K\.TABLE_NAME = ([\s\S]*?)\s+AND K\.CONSTRAINT_SCHEMA = ([\s\S]*);$/.exec(w)
                    assert.ok(m, `${dialect} 查詢形狀不符: ${JSON.stringify(w)}`)
                    assert.strictEqual(m[1], et, `${dialect} 表名 ${JSON.stringify(t)}`)
                    assert.strictEqual(m[2], ed, `${dialect} 資料庫名 ${JSON.stringify(d)}`)
                }
            }
        })

        it('U6 postgres: 表名為字串字面值(單引號加倍; 含反斜線者為E\'...\'), 逐字', async function() {
            for (let [t, e] of [
                ['users', '\'users\''],
                ['o\'k', '\'o\'\'k\''],
                ['o"k', '\'o"k\''],
                ['a\\b', 'E\'a\\\\b\''],
                //反斜線在首位(非首位之判斷以「>= 0」含首位)
                ['\\b', 'E\'\\\\b\''],
                ['a\\\'b', 'E\'a\\\\\'\'b\''],
                ['x\' OR \'1\'=\'1', '\'x\'\' OR \'\'1\'\'=\'\'1\''],
                ['a\nb', '\'a\nb\''],
                ['a b', '\'a b\''],
                ['使用者', '\'使用者\''],
            ]) {
                let sql = await fkSql('postgres', t, 'db1')
                assert.ok(sql.endsWith(`WHERE o.conrelid = (SELECT oid FROM pg_class WHERE relname = ${e} LIMIT 1)`), `${JSON.stringify(t)}: ${JSON.stringify(sql.slice(-80))}`)
            }
        })

        it('U6 postgres指定schema之建表清單查詢: schema為字串字面值, 逐字', async function() {
            for (let [s, e] of [['public', '\'public\''], ['o\'k', '\'o\'\'k\''], ['a\\b', 'E\'a\\\\b\''], ['x\' OR \'1\'=\'1', '\'x\'\' OR \'\'1\'\'=\'\'1\'']]) {
                let r = await inject({
                    dialect: 'postgres',
                    tables: [],
                    desc: { t: mk([['id', col('INT')]]) },
                    opt: { schema: s },
                    onQuery: (sql) => (sql.indexOf('SELECT table_name') === 0 ? [['t']] : []),
                })
                assert.strictEqual(r.err, null)
                assert.strictEqual(r.sqls[0], `SELECT table_name FROM information_schema.tables WHERE table_schema = ${e} AND table_type LIKE '%TABLE' AND table_name != 'spatial_ref_sys';`)
            }
        })

        it('U6 mssql: 表名為字串字面值(單引號加倍, 名稱內之單引號不被刪除; 含非ASCII者加N前綴), 逐字', async function() {
            for (let [t, e] of [
                ['users', '\'users\''],
                ['o\'k', '\'o\'\'k\''],
                ['o"k', '\'o"k\''],
                ['a\\b', '\'a\\b\''],
                ['x\' OR \'1\'=\'1', '\'x\'\' OR \'\'1\'\'=\'\'1\''],
                ['a b', '\'a b\''],
                ['order', '\'order\''],
                ['使用者', 'N\'使用者\''],
                ['a\u{1f600}b', 'N\'a\u{1f600}b\''],
            ]) {
                let sql = await fkSql('mssql', t, 'db1')
                assert.ok(sql.endsWith(`WHERE ccu.table_name = ${e}`), `${JSON.stringify(t)}: ${JSON.stringify(sql.slice(-60))}`)
            }
        })

        it('U6 sqlite之識別字: 關鍵字(含關鍵字清單之首尾abort、without, 不分大小寫)一律加雙引號, 其餘普通名稱(含只是以關鍵字起首者)原樣', function() {
            let q = dialects.sqlite.quoteIdent
            for (let k of ['abort', 'ABORT', 'Without', 'without', 'order', 'select']) {
                assert.strictEqual(q(k), `"${k}"`, k)
            }
            for (let k of ['aborted', 'withoutx', 'users', '_x', 'a$b', 'a1']) {
                assert.strictEqual(q(k), k, k)
            }
        })

        it('U6 表名非字串(僅第三方showAllTables可能給出): 各方言之跳脫函數先以String()轉為字串再跳脫, 不拋錯', function() {
            assert.strictEqual(dialects.sqlite.getForeignKeysQuery(5, 'db1'), 'PRAGMA foreign_key_list("5");')
            assert.strictEqual(dialects.sqlite.getForeignKeysQuery(true, 'db1'), 'PRAGMA foreign_key_list(true);')
            assert.match(dialects.mysql.getForeignKeysQuery(5, 6), /K\.TABLE_NAME = '5'\s+AND K\.CONSTRAINT_SCHEMA = '6';$/)
            assert.ok(dialects.postgres.getForeignKeysQuery(5, 'db1').endsWith('relname = \'5\' LIMIT 1)'))
            assert.ok(dialects.mssql.getForeignKeysQuery(5, 'db1').endsWith('ccu.table_name = \'5\''))
        })
    })


    describe('U7 寫檔前之檔名檢查(write)', function() {
        let wdir = path.resolve('./test/_tmp/unit-modelfile')

        before(function() {
            fs.rmSync(wdir, { recursive: true, force: true })
        })

        after(function() {
            fs.rmSync(wdir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
        })

        //callWrite, 直接以有序之{ 表名: 文字 }呼叫write(鍵序即檢查之順序, 不經非同步之描述表流程, 故序號確定)
        function callWrite(attributes, directory, isFn) {
            let seq = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false })
            let auto = new AutoSequelize(seq, null, null, { dialect: 'sqlite', directory }, () => {}, isFn)
            return new Promise((resolve) => {
                auto.write(attributes, null, (err) => resolve(err || null))
            })
        }

        it('U7 多張表中有多個無效檔名: 序號為鍵序中「第一個」無效者(非最後一個), 筆數為全部無效者之數量, 訊息不含表名, 先於建立資料夾、不寫任何檔', async function() {
            let md = path.join(wdir, 'models1')
            let attrs = { 'good1': 'x', 'a/b': 'x', 'good2': 'x', '..': 'x', 'good3': 'x' }
            let err = await callWrite(attrs, md, (n) => isFileName(n))
            assert.ok(err instanceof AutoSequelize.FixedMsg)
            assert.strictEqual(err.message, 'invalid table name: not usable as a file name (2 of 5 tables, first at index 1), no model file written')
            assert.ok(!fs.existsSync(md), '檔名檢查須先於建立資料夾')

            //無效者只有最後一個: 序號為其位置
            let err2 = await callWrite({ 'good1': 'x', 'good2': 'x', 'a/b': 'x' }, path.join(wdir, 'models2'), (n) => isFileName(n))
            assert.strictEqual(err2.message, 'invalid table name: not usable as a file name (1 of 3 tables, first at index 2), no model file written')
        })

        it('U7 第一個無效檔名在鍵序首位且其後另有無效者: 序號仍為0(不被其後之無效者取代)', async function() {
            let err = await callWrite({ 'a/b': 'x', 'good': 'x', '..': 'x', 'c/d': 'x' }, path.join(wdir, 'models5'), (n) => isFileName(n))
            assert.ok(err instanceof AutoSequelize.FixedMsg)
            assert.strictEqual(err.message, 'invalid table name: not usable as a file name (3 of 4 tables, first at index 0), no model file written')
            assert.ok(!fs.existsSync(path.join(wdir, 'models5')))
        })

        it('U7 全部為有效檔名: 寫出各表之檔; 未注入isFileName(null)一律拒絕(fail-closed)', async function() {
            let md = path.join(wdir, 'models3')
            let err = await callWrite({ t1: 'x', t2: 'y' }, md, (n) => isFileName(n))
            assert.strictEqual(err, null)
            assert.deepStrictEqual(fs.readdirSync(md).sort(), ['t1.js', 't2.js'])

            let md4 = path.join(wdir, 'models4')
            let err2 = await callWrite({ t1: 'x' }, md4, null)
            assert.ok(err2 instanceof AutoSequelize.FixedMsg)
            assert.ok(!fs.existsSync(md4))
        })
    })


    describe('U8 連線關閉(closeQuiet): 關閉之失敗不改變結果, 不產生未處理之拒絕', function() {
        //關閉之失敗若被重拋(同步拋錯逃出回呼), callback不會被呼叫而懸置: 以較短之時限使其現形為失敗而非等滿全域之180秒
        this.timeout(15000)

        //關閉之各種失敗形狀: 回傳reject之promise、同步拋錯、回傳reject之thenable
        let closers = [
            ['回傳reject之promise', () => Promise.reject(new Error('close boom'))],
            ['同步拋錯', () => {
                throw new Error('close throw')
            }],
            ['回傳reject之thenable', () => ({
                then(resolve, reject) {
                    reject(new Error('close thenable'))
                },
            })],
        ]

        //runWith, 以注入之close跑AutoSequelize.run; mode: ok(成功)、list(建表清單失敗)、gen(產生模型文字時拋錯: 欄位型別為無原型之物件)
        function runWith(mode, closer) {
            let seq = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false })
            let auto = new AutoSequelize(seq, null, null, { dialect: 'sqlite', directory: '' }, () => {}, null)
            let boom = new Error('list boom')
            let n = 0
            seq.close = function() {
                n++
                return closer()
            }
            auto.queryInterface.showAllTables = () => (mode === 'list' ? Promise.reject(boom) : Promise.resolve(['t']))
            auto.queryInterface.describeTable = () => Promise.resolve(mk([['c', col(mode === 'gen' ? Object.create(null) : 'INTEGER')]]))
            seq.query = () => Promise.resolve([])
            return new Promise((resolve) => {
                auto.run((err, text) => resolve({ err, text, n, boom }))
            })
        }

        //watch, 執行期間收集unhandledRejection(mocha不將其判為失敗, 須自行收集; 斷言前先讓出事件迴圈兩輪)
        async function watch(fn) {
            let seen = []
            let onRej = (e) => seen.push(e)
            process.on('unhandledRejection', onRej)
            try {
                let res = await fn()
                await new Promise((resolve) => setImmediate(resolve))
                await new Promise((resolve) => setImmediate(resolve))
                return { res, seen }
            }
            finally {
                process.off('unhandledRejection', onRej)
            }
        }

        it('U8 成功路徑: 關閉失敗時仍回傳模型文字(callback(false, text)), 關閉一次, 無未處理之拒絕', async function() {
            for (let [lab, closer] of closers) {
                let { res: r, seen } = await watch(() => runWith('ok', closer))
                assert.strictEqual(r.err, false, lab)
                assert.strictEqual(typeof r.text.t, 'string', lab)
                assert.strictEqual(r.n, 1, lab)
                assert.deepStrictEqual(seen, [], lab)
            }
        })

        it('U8 建表清單失敗: callback之錯誤仍為原錯誤(不被關閉之失敗取代), 關閉一次, 無未處理之拒絕', async function() {
            for (let [lab, closer] of closers) {
                let { res: r, seen } = await watch(() => runWith('list', closer))
                assert.strictEqual(r.err, r.boom, lab)
                assert.strictEqual(r.text, undefined, lab)
                assert.strictEqual(r.n, 1, lab)
                assert.deepStrictEqual(seen, [], lab)
            }
        })

        it('U8 產生模型文字時拋錯: callback之錯誤為該拋錯(不被關閉之失敗取代), 不產生模型文字, 關閉一次, 無未處理之拒絕', async function() {
            for (let [lab, closer] of closers) {
                let { res: r, seen } = await watch(() => runWith('gen', closer))
                assert.ok(r.err instanceof Error, lab)
                assert.ok(!/^close /.test(r.err.message), `${lab}: ${r.err.message}`)
                assert.strictEqual(r.text, undefined, lab)
                assert.strictEqual(r.n, 1, lab)
                assert.deepStrictEqual(seen, [], lab)
            }
        })
    })


    //U9 為通用變異檢查(mutcheck)之存活者補案: 逐項對應變異之位置(src/auto-sequelize.js 之行號見規則帳本 R12、R13 之變異驗證段)
    describe('U9 補案: 非字串之bit預設值與空型別、查詢之同步拋錯、同欄多列之合併、主鍵與外鍵並存、描述表結果之原型', function() {
        //同步拋錯若逃出回呼, callback不會被呼叫而懸置: 以較短之時限使其現形為失敗
        this.timeout(15000)

        it('U9 bit之非字串預設值(僅第三方describeTable可能給出; 與修前相同): mysql之bit(1)與mssql之bit寫為數字0(不經一般數字之字面值), 型別為BOOLEAN, 不拋錯', async function() {
            for (let v of [1, true, 0]) {
                let { c } = await one('mysql', col('bit(1)', { defaultValue: v }))
                assert.strictEqual(c.defaultValue, 0, `mysql ${v}`)
                assert.strictEqual(c.type, 'DataTypes.BOOLEAN')
            }
            for (let v of [1, 0]) {
                let { c } = await one('mssql', col('bit', { defaultValue: v }))
                assert.strictEqual(c.defaultValue, 0, `mssql ${v}`)
                assert.strictEqual(c.type, 'DataTypes.BOOLEAN')
            }
        })

        it('U9 型別為null、undefined、0、false(僅第三方describeTable可能給出; 修前於型別對應處拋錯): 視為空型別, 原值為字面值, 不拋錯', async function() {
            for (let [v, exp] of [[null, null], [undefined, undefined], [0, 0], [false, false]]) {
                let { c } = await one('mysql', col(v))
                assert.ok(hasOwn(c, 'type'), String(v))
                assert.strictEqual(c.type, exp, String(v))
            }
        })

        it('U9 外鍵查詢之執行同步拋錯(替身之query拋錯): 以該錯誤結束(callback(err)), 不懸置', async function() {
            for (let d of ['mysql', 'postgres', 'mssql']) {
                let boom = new Error('query boom')
                let r = await inject({
                    dialect: d,
                    tables: d === 'mssql' ? [{ tableName: 't' }] : ['t'],
                    desc: { t: mk([['c', col('INT(11)')]]) },
                    onQuery: () => {
                        throw boom
                    },
                })
                assert.strictEqual(r.err, boom, d)
                assert.strictEqual(r.text, undefined, d)
            }
        })

        it('U9 外鍵查詢字串之組成拋錯(表名為無法轉為字串之值, 僅第三方showAllTables可能給出): 以該錯誤(TypeError)結束, 不懸置', async function() {
            for (let d of ['mysql', 'postgres', 'mssql']) {
                let bad = Object.create(null)
                let r = await inject({ dialect: d, tables: d === 'mssql' ? [{ tableName: bad }] : [bad], desc: {} })
                assert.ok(r.err instanceof TypeError, d)
                assert.strictEqual(r.text, undefined, d)
            }
        })

        it('U9 同一欄之多列外鍵查詢結果(如主鍵之列與外鍵之列): 合併為同一筆(兩列之屬性皆保有), 模型檔之欄同時有primaryKey與references', async function() {
            let rows = [
                { constraint_name: 'fk_c', source_column: 'c', target_table: 'u', target_column: 'id', extra: '', column_key: 'MUL' },
                { constraint_name: 'PRIMARY', source_column: 'c', target_table: null, target_column: null, extra: '', column_key: 'PRI' },
            ]
            let r = await inject({ dialect: 'mysql', tables: ['t'], desc: { t: mk([['c', col('INT(11)', { primaryKey: true })]]) }, onQuery: () => rows })
            assert.strictEqual(r.err, null, String(r.err && r.err.message))
            let fk = own(own(r.foreignKeys, 't'), 'c')
            assert.strictEqual(fk.isForeignKey, true)
            assert.strictEqual(fk.isPrimaryKey, true)
            assert.strictEqual(fk.constraint_name, 'PRIMARY', '後列之屬性覆蓋前列')
            let m = loadModel(r.text.t)
            assert.ok(m.ok, String(m.err && m.err.message))
            let c = own(m.attrs, 'c')
            assert.strictEqual(c.primaryKey, true)
            assert.deepStrictEqual(fix(c.references), { model: 'u', key: 'id' })
        })

        it('U9 欄為主鍵而外鍵之列不是主鍵之列(同修前之判斷): 不寫出primaryKey, 仍寫出references', async function() {
            let rows = [{ constraint_name: 'fk_c', source_column: 'c', target_table: 'u', target_column: 'id', extra: '', column_key: 'MUL' }]
            let r = await inject({ dialect: 'mysql', tables: ['t'], desc: { t: mk([['c', col('INT(11)', { primaryKey: true })]]) }, onQuery: () => rows })
            assert.strictEqual(r.err, null, String(r.err && r.err.message))
            let m = loadModel(r.text.t)
            assert.ok(m.ok, String(m.err && m.err.message))
            let c = own(m.attrs, 'c')
            assert.ok(!hasOwn(c, 'primaryKey'))
            assert.deepStrictEqual(fix(c.references), { model: 'u', key: 'id' })
        })

        it('U9 描述表之結果為無原型之物件或類別實例(僅第三方describeTable可能給出): 欄位照常取得, 不拋錯、不多出__proto__欄', async function() {
            let nul = Object.create(null)
            nul.c = col('INT(11)')
            class F {}
            let inst = Object.assign(new F(), { c: col('INT(11)') })
            for (let [lab, f] of [['無原型', nul], ['類別實例', inst]]) {
                let r = await inject({ dialect: 'mysql', tables: ['t'], desc: { t: f } })
                assert.strictEqual(r.err, null, `${lab}: ${r.err && r.err.message}`)
                assert.deepStrictEqual(Object.keys(own(r.tables, 't')), ['c'], lab)
            }
        })

        it('U9 Object.prototype被汙染(type為字串)時: 欄位表之原型為Object.prototype者不被當成__proto__欄', async function() {
            //測試刻意汙染Object.prototype(不可列舉之type), finally內刪除並再斷言已復原
            // eslint-disable-next-line no-extend-native
            Object.defineProperty(Object.prototype, 'type', { value: 'polluted', configurable: true, enumerable: false, writable: true })
            try {
                let r = await inject({ dialect: 'mysql', tables: ['t'], desc: { t: mk([['c', col('INT(11)')]]) } })
                assert.strictEqual(r.err, null, String(r.err && r.err.message))
                assert.deepStrictEqual(Object.keys(own(r.tables, 't')), ['c'])
            }
            finally {
                delete Object.prototype.type
            }
            assert.strictEqual(({}).type, undefined, 'Object.prototype之汙染未復原')
        })
    })


    //U10 表清單之元素形狀(rulebook R15): showAllTables於mysql、postgres、sqlite回表名字串, 於mariadb、mssql回{ tableName, schema }物件(取tableName);
    //mariadb之公開介面全程(sequelize之mariadb方言為真實程式)另見test/api-mariadb.test.mjs
    describe('U10 表清單之元素形狀: 字串與{ tableName, schema }物件', function() {
        this.timeout(15000)

        let NAMES = ['t1', 't2', 't3']
        let SHAPES = {
            mysql: (n) => n,
            postgres: (n) => n,
            sqlite: (n) => n,
            mariadb: (n) => ({ tableName: n, schema: 'db1' }),
            mssql: (n) => ({ tableName: n, schema: 'dbo' }),
        }
        let descOf = () => new Map(NAMES.map((n) => [n, mk([['c', col('INT(11)')]])]))

        it('U10 五方言: 模型文字、tables之鍵皆為表名, 外鍵查詢帶表名而非[object Object]', async function() {
            for (let [dialect, shape] of Object.entries(SHAPES)) {
                let r = await inject({ dialect, tables: NAMES.map(shape), desc: descOf() })
                assert.strictEqual(r.err, null, `${dialect}: ${r.err && r.err.message}`)
                assert.deepStrictEqual(Object.keys(r.text).sort(), NAMES, dialect)
                assert.deepStrictEqual(Object.keys(r.tables).sort(), NAMES, dialect)
                for (let n of NAMES) {
                    assert.strictEqual(loadModel(r.text[n]).name, n, dialect)
                    assert.ok(r.sqls.some((s) => s.includes(n)), `${dialect}: 查詢未帶${n}`)
                }
                assert.ok(!r.sqls.some((s) => s.includes('[object Object]')), dialect)
            }
        })

        it('U10 postgres指定schema之表清單(經query取得, 為字串): 表名照舊', async function() {
            let r = await inject({
                dialect: 'postgres',
                tables: [],
                desc: descOf(),
                opt: { schema: 's1' },
                onQuery: (sql) => (sql.includes('information_schema.tables') ? NAMES : []),
            })
            assert.strictEqual(r.err, null, String(r.err && r.err.message))
            assert.deepStrictEqual(Object.keys(r.text).sort(), NAMES)
        })

        it('U10 表名不是字串(僅第三方showAllTables可能給出之數字): tables、foreignKeys與模型文字皆以其字串為鍵, 不拋錯', async function() {
            let row = { constraint_name: 'fk', source_column: 'c', target_table: 'u', target_column: 'id', extra: '', column_key: 'MUL' }
            let r = await inject({ dialect: 'mysql', tables: [5], desc: new Map([[5, mk([['c', col('INT(11)')]])]]), onQuery: () => [row] })
            assert.strictEqual(r.err, null, String(r.err && r.err.message))
            assert.deepStrictEqual([Object.keys(r.tables), Object.keys(r.foreignKeys), Object.keys(r.text)], [['5'], ['5'], ['5']])
        })

        it('U10 tables與skipTables選項(直接使用AutoSequelize者)於物件形清單以表名比對', async function() {
            for (let dialect of ['mariadb', 'mssql']) {
                let objs = NAMES.map(SHAPES[dialect])
                let a = await inject({ dialect, tables: objs, desc: descOf(), opt: { tables: ['t2'] } })
                assert.deepStrictEqual(Object.keys(a.text), ['t2'], dialect)
                let b = await inject({ dialect, tables: objs, desc: descOf(), opt: { skipTables: ['t2'] } })
                assert.deepStrictEqual(Object.keys(b.text).sort(), ['t1', 't3'], dialect)
            }
        })
    })

    describe('U11 外鍵查詢列之唯一鍵、主鍵、流水號判定(方言之isUnique/isPrimaryKey/isSerialKey)', function() {

        this.timeout(15000)

        it('U11 mysql之外鍵查詢列: column_key為UNI者unique, constraint_name為PRIMARY者主鍵, extra為auto_increment者autoIncrement且不寫預設值, 一般外鍵只有references', async function() {
            //describeTable之回傳不帶autoIncrement, 使模型檔之autoIncrement只來自外鍵查詢列之判定
            let desc = {
                t: mk([
                    ['id', col('INT', { allowNull: false, primaryKey: true, defaultValue: '0' })],
                    ['code', col('VARCHAR(20)')],
                    ['ref_id', col('INT')],
                ]),
            }
            let row = (source_column, extra) => ({ source_column, target_table: null, target_column: null, extra: '', column_key: '', ...extra })
            let rows = [
                row('id', { constraint_name: 'PRIMARY', column_key: 'PRI', extra: 'auto_increment' }),
                row('code', { constraint_name: 'uq_code', column_key: 'UNI' }),
                row('ref_id', { constraint_name: 'fk_ref', column_key: 'MUL', target_table: 'p', target_column: 'id' }),
            ]
            let r = await inject({ dialect: 'mysql', tables: ['t'], desc, onQuery: () => rows })
            assert.strictEqual(r.err, null, String(r.err && r.err.message))

            let flags = (c) => ['isUnique', 'isPrimaryKey', 'isSerialKey'].filter((k) => own(own(own(r.foreignKeys, 't'), c), k) === true)
            assert.deepStrictEqual(flags('id'), ['isPrimaryKey', 'isSerialKey'])
            assert.deepStrictEqual(flags('code'), ['isUnique'])
            assert.deepStrictEqual(flags('ref_id'), [])

            let m = loadModel(r.text.t)
            assert.ok(m.ok, `載入失敗: ${m.err && m.err.message}`)
            assert.strictEqual(m.attrs.id.autoIncrement, true)
            assert.strictEqual(m.attrs.id.primaryKey, true)
            assert.ok(!hasOwn(m.attrs.id, 'defaultValue'), '流水號欄不寫預設值')
            assert.strictEqual(m.attrs.code.unique, true)
            assert.ok(!hasOwn(m.attrs.id, 'unique') && !hasOwn(m.attrs.ref_id, 'unique'), '非唯一鍵欄不寫unique')
            assert.ok(!hasOwn(m.attrs.code, 'autoIncrement') && !hasOwn(m.attrs.ref_id, 'autoIncrement'), '非流水號欄不寫autoIncrement')
            assert.deepStrictEqual({ ...m.attrs.ref_id.references }, { model: 'p', key: 'id' })
        })
    })


    //U12 主鍵與外鍵並存(rulebook R16): sqlite之實檔案見test/api-result.test.mjs, 此處為其餘方言之外鍵查詢形狀
    describe('U12 主鍵之判定: 描述為主鍵之欄兼為外鍵', function() {
        this.timeout(15000)

        //pkOf, 模型檔內各欄是否有primaryKey與references: { 欄名: [主鍵, 外鍵目標] }
        let pkOf = (text) => {
            let m = loadModel(text)
            assert.ok(m.ok, `載入失敗: ${m.err && m.err.message}`)
            return Object.fromEntries(m.keys.map((k) => {
                let a = own(m.attrs, k)
                return [k, [a.primaryKey === true, a.references ? `${a.references.model}.${a.references.key}` : null]]
            }))
        }
        let pk = (type) => col(type, { allowNull: false, primaryKey: true })

        it('U12 postgres(外鍵查詢只列各約束之第一欄): 複合主鍵之各欄皆寫出primaryKey, 兼為外鍵者另有references; 不是主鍵之外鍵欄不寫', async function() {
            let rows = [
                { constraint_name: 'j_pkey', source_column: 'a', contype: 'p', target_table: null, target_column: null, extra: null },
                { constraint_name: 'fk_a', source_column: 'a', contype: 'f', target_table: 'p', target_column: 'id', extra: null },
                { constraint_name: 'fk_b', source_column: 'b', contype: 'f', target_table: 'q', target_column: 'id', extra: null },
                { constraint_name: 'fk_c', source_column: 'c', contype: 'f', target_table: 'r', target_column: 'id', extra: null },
            ]
            let desc = { j: mk([['a', pk('INTEGER')], ['b', pk('INTEGER')], ['d', pk('INTEGER')], ['c', col('INTEGER')], ['e', col('INTEGER')]]) }
            let r = await inject({ dialect: 'postgres', tables: ['j'], desc, onQuery: () => rows })
            assert.strictEqual(r.err, null, String(r.err && r.err.message))
            assert.deepStrictEqual(pkOf(r.text.j), { a: [true, 'p.id'], b: [true, 'q.id'], d: [true, null], c: [false, 'r.id'], e: [false, null] })
        })

        it('U12 mysql、mariadb、mssql(外鍵查詢逐欄列出主鍵約束): 複合主鍵兼外鍵之各欄皆寫出primaryKey與references', async function() {
            let my = (c, t) => [
                { constraint_name: 'PRIMARY', source_column: c, target_table: null, target_column: null, extra: '', column_key: 'PRI' },
                { constraint_name: 'fk_' + c, source_column: c, target_table: t, target_column: 'id', extra: '', column_key: 'PRI' },
            ]
            let ms = (c, t) => [
                { constraint_name: 'PK_j', source_column: c, target_table: null, target_column: null, constraint_type: 'PRIMARY KEY', is_identity: false },
                { constraint_name: 'FK_' + c, source_column: c, target_table: t, target_column: 'id', constraint_type: 'FOREIGN KEY', is_identity: false },
            ]
            for (let [dialect, f] of [['mysql', my], ['mariadb', my], ['mssql', ms]]) {
                let desc = { j: mk([['a', pk('INT')], ['b', pk('INT')], ['c', col('INT')]]) }
                let r = await inject({ dialect, tables: ['j'].map((n) => (dialect === 'mssql' ? { tableName: n } : n)), desc, onQuery: () => [...f('a', 'p'), ...f('b', 'q')] })
                assert.strictEqual(r.err, null, `${dialect}: ${r.err && r.err.message}`)
                assert.deepStrictEqual(pkOf(r.text.j), { a: [true, 'p.id'], b: [true, 'q.id'], c: [false, null] }, dialect)
            }
        })

        it('U12 mysql、mariadb之表沒有主鍵(不可空之唯一鍵欄被描述為主鍵): 外鍵查詢只有唯一鍵之列者不寫primaryKey; mssql以相同方式判斷', async function() {
            let my = { constraint_name: 'uq_c', source_column: 'c', target_table: null, target_column: null, extra: '', column_key: 'UNI' }
            let ms = { constraint_name: 'UQ_c', source_column: 'c', target_table: null, target_column: null, constraint_type: 'UNIQUE', is_identity: false }
            for (let [dialect, row] of [['mysql', my], ['mariadb', my], ['mssql', ms]]) {
                let r = await inject({ dialect, tables: ['t'], desc: { t: mk([['c', pk('INT')], ['d', pk('INT')]]) }, onQuery: () => [row] })
                assert.strictEqual(r.err, null, String(r.err && r.err.message))
                //沒有查詢結果之欄(d)以描述為準
                assert.deepStrictEqual(pkOf(r.text.t), { c: [false, null], d: [true, null] }, dialect)
            }
        })

        it('U12 外鍵查詢列之來源欄或目標欄為null: 不是外鍵(不寫references), foreignKeys仍保有該列(來源欄為null者鍵為\'null\')', async function() {
            let rows = [
                { constraint_name: 'x1', source_column: null, target_table: 'u', target_column: 'id', extra: '', column_key: '' },
                { constraint_name: 'x2', source_column: 'c', target_table: 'u', target_column: null, extra: '', column_key: '' },
            ]
            let r = await inject({ dialect: 'mysql', tables: ['t'], desc: { t: mk([['c', col('INT(11)')]]) }, onQuery: () => rows })
            assert.strictEqual(r.err, null, String(r.err && r.err.message))
            let fks = own(r.foreignKeys, 't')
            assert.deepStrictEqual(Object.keys(fks), ['null', 'c'])
            assert.deepStrictEqual([fks.null.constraint_name, fks.c.constraint_name], ['x1', 'x2'])
            assert.ok(!hasOwn(fks.null, 'isForeignKey') && !hasOwn(fks.c, 'isForeignKey'))
            assert.deepStrictEqual(pkOf(r.text.t), { c: [false, null] })
        })
    })


    //U13 同名而分屬不同schema之表(rulebook R15)
    describe('U13 建表清單內有同名之表(分屬不同schema)', function() {
        this.timeout(15000)

        const MSG = 'invalid table list: the same table name is in more than one schema, no model file written'
        let wdir = path.resolve('./test/_tmp/unit-modelfile-u13')
        let desc = () => new Map(['t1', 't2', 'secret_t'].map((n) => [n, mk([['c', col('INT')]])]))

        after(function() {
            fs.rmSync(wdir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
        })

        it('U13 mssql(物件形)與postgres(字串形): 以固定訊息結束(不含表名), 不查外鍵、不描述表、不建資料夾, 不論directory是否為空', async function() {
            let lists = {
                mssql: [{ tableName: 't1', schema: 'dbo' }, { tableName: 'secret_t', schema: 'dbo' }, { tableName: 'secret_t', schema: 'sales' }],
                postgres: ['t1', 'secret_t', 'secret_t'],
            }
            for (let [dialect, tables] of Object.entries(lists)) {
                for (let directory of ['', path.join(wdir, dialect)]) {
                    let r = await inject({ dialect, tables, desc: desc(), opt: { directory } })
                    assert.ok(r.err instanceof AutoSequelize.FixedMsg, dialect)
                    assert.strictEqual(r.err.message, MSG)
                    assert.strictEqual(r.text, undefined)
                    assert.deepStrictEqual(r.sqls, [], `${dialect}: 不再查詢`)
                    assert.deepStrictEqual(r.tables, {})
                    assert.ok(!fs.existsSync(wdir), '不建資料夾')
                }
            }
        })

        it('U13 tables、skipTables選項(直接使用AutoSequelize者)未選取同名之表時照常完成, 選取者拒絕', async function() {
            let tables = [{ tableName: 't1', schema: 'dbo' }, { tableName: 't2', schema: 'dbo' }, { tableName: 't2', schema: 'sales' }]
            let run = (opt) => inject({ dialect: 'mssql', tables, desc: desc(), opt })
            let a = await run({ tables: ['t1'] })
            assert.strictEqual(a.err, null, String(a.err && a.err.message))
            assert.deepStrictEqual(Object.keys(a.text), ['t1'])
            let b = await run({ skipTables: ['t2'] })
            assert.strictEqual(b.err, null, String(b.err && b.err.message))
            assert.deepStrictEqual(Object.keys(b.text), ['t1'])
            for (let opt of [{ tables: ['t2'] }, { skipTables: ['t1'] }]) {
                let c = await run(opt)
                assert.ok(c.err instanceof AutoSequelize.FixedMsg, JSON.stringify(opt))
                assert.strictEqual(c.err.message, MSG)
            }
        })
    })


    //U14 縮排(內部選項spaces、indentation; 公開介面恆為1個Tab): 由wsemi之rep組成
    describe('U14 縮排選項', function() {
        this.timeout(15000)

        it('U14 模型文字之縮排: 預設1個Tab, indentation為Tab數, spaces為true時為空白數; typescript之表對應檔(db.tables.ts)亦同', async function() {
            for (let [opt, unit] of [[{}, '\t'], [{ indentation: 2 }, '\t\t'], [{ spaces: true, indentation: 4 }, '    '], [{ spaces: 1, indentation: 1 }, '\t'], [{ indentation: 0 }, '']]) {
                let r = await inject({ dialect: 'mysql', tables: ['t'], desc: { t: mk([['c', col('INT(11)')]]) }, opt })
                assert.strictEqual(r.err, null, String(r.err && r.err.message))
                let ls = r.text.t.split('\n')
                assert.strictEqual(ls[3], unit + 'return sequelize.define(\'t\', {', JSON.stringify(opt))
                assert.strictEqual(ls[4], unit + unit + '\'c\': {', JSON.stringify(opt))
                assert.strictEqual(ls[5], unit + unit + unit + 'type: DataTypes.INTEGER(11),', JSON.stringify(opt))
                assert.deepStrictEqual(ls.slice(-5), [unit + '}, {', unit + unit + 'tableName: \'t\'', unit + '});', '};', ''], JSON.stringify(opt))
                let ts = tsHelper.model.generateTableModels(['t'], opt.spaces, opt.indentation === undefined ? 1 : opt.indentation, false, false).split('\n')
                assert.ok(ts.includes(unit + 't:def.tModel;'), JSON.stringify(opt))
                assert.ok(ts.includes(unit + 'const tables:ITables = {'), JSON.stringify(opt))
            }
        })

        it('U14 indentation不是0以上之整數(內部選項之無效值): 以該錯誤結束(callback(err)), 不懸置, 不產生模型文字', async function() {
            for (let indentation of [-1, 1.5, NaN, Infinity]) {
                let r = await inject({ dialect: 'mysql', tables: ['t'], desc: { t: mk([['c', col('INT(11)')]]) }, opt: { indentation } })
                assert.ok(r.err instanceof Error, String(indentation))
                assert.strictEqual(r.text, undefined)
            }
        })
    })
})
