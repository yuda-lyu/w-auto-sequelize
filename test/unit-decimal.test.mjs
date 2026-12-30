import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import Sequelize from 'sequelize'
import AutoSequelize from '../src/auto-sequelize.js'
import dialects from '../src/dialects.js'
import tsHelper from '../src/ts-helper.js'
import { loadModel, gen, qi } from './tools/modelVm.mjs'
import { mk, col, inject } from './tools/injectDesc.mjs'


//rulebook R19: 小數欄之型別與精度.
//  decimal、dec、numeric帶精度者一律寫成DataTypes.DECIMAL(p)或DataTypes.DECIMAL(p, s), 不寫成DOUBLE; mysql、mariadb之unsigned、zerofill照附;
//  postgres、mssql之describeTable不含精度, 另以一次查詢取得(每表至多一次, 沒有小數欄者不查), 併入回傳之type; 查詢失敗或查無該欄者拒絕, 不寫成沒有精度;
//  沒有精度者: postgres之numeric與裸decimal為DataTypes.DECIMAL, sqlite之裸numeric維持DataTypes.DOUBLE
//案名以[對照]起首者為守既有行為之案(修前即為綠)

let dir = path.resolve('./test/_tmp/unit-decimal')

//isPrecision, 是否為精度查詢
let isPrecision = (sql) => sql.includes('NUMERIC_PRECISION')

//typeText, 模型文字內欄c之type運算式原文(逐字, 含逗號後之空白)
function typeText(text) {
    let m = /^\t*type: (.*?),?$/m.exec(text)
    assert.ok(m, text)
    return m[1]
}

//typeOf, 以注入之描述產生單表單欄之模型, 回傳{ text: type之原文, type: 回傳值tables內之type, sqls }
async function typeOf(dialect, type, prec) {
    let tables = dialect === 'mssql' || dialect === 'mariadb' ? [{ tableName: 't', schema: 's' }] : ['t']
    let r = await inject({
        dialect,
        tables,
        desc: { t: mk([['c', col(type)]]) },
        onQuery: (sql) => (isPrecision(sql) && prec !== undefined ? [{ column_name: 'c', numeric_precision: prec[0], numeric_scale: prec[1] }] : []),
    })
    assert.equal(r.err, null, String(r.err && r.err.message))
    assert.ok(loadModel(r.text.t).ok)
    return { text: typeText(r.text.t), type: r.tables.t.c.type, sqls: r.sqls }
}


describe('unit-decimal (R19 小數欄之型別與精度)', function() {
    //注入之案為毫秒級; 時限取20秒使callback不被呼叫之缺陷現形為紅案
    this.timeout(20000)

    after(function() {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    })

    describe('S1 型別字串帶精度者', function() {

        it('S1 mysql、mariadb、sqlite: decimal、dec、numeric帶精度者皆為DECIMAL(p)或DECIMAL(p, s), 不分大小寫與空白', async function() {
            for (let dialect of ['mysql', 'mariadb', 'sqlite']) {
                for (let [type, e] of [
                    ['DECIMAL(10,2)', 'DataTypes.DECIMAL(10, 2)'],
                    ['decimal(10,2)', 'DataTypes.DECIMAL(10, 2)'],
                    ['Decimal ( 10 , 2 )', 'DataTypes.DECIMAL(10, 2)'],
                    ['DECIMAL(5)', 'DataTypes.DECIMAL(5)'],
                    ['DECIMAL(18,0)', 'DataTypes.DECIMAL(18, 0)'],
                    ['NUMERIC(10,2)', 'DataTypes.DECIMAL(10, 2)'],
                    ['numeric(5)', 'DataTypes.DECIMAL(5)'],
                    ['NUMERIC (38, 10)', 'DataTypes.DECIMAL(38, 10)'],
                    ['DEC(10,2)', 'DataTypes.DECIMAL(10, 2)'],
                    ['dec (7)', 'DataTypes.DECIMAL(7)'],
                    ['DECIMAL(010,02)', 'DataTypes.DECIMAL(10, 2)'],
                ]) {
                    let r = await typeOf(dialect, type)
                    assert.equal(r.text, e, `${dialect} ${type}`)
                    assert.equal(r.type, type, `${dialect} ${type}: 回傳之type為資料庫之原文`)
                }
            }
        })

        it('S1 mysql、mariadb: unsigned、zerofill附於精度之後, 次序同整數', async function() {
            for (let dialect of ['mysql', 'mariadb']) {
                for (let [type, e] of [
                    ['DECIMAL(10,2) UNSIGNED', 'DataTypes.DECIMAL(10, 2).UNSIGNED'],
                    ['DECIMAL(10,2) UNSIGNED ZEROFILL', 'DataTypes.DECIMAL(10, 2).UNSIGNED.ZEROFILL'],
                    ['DECIMAL(10,0) ZEROFILL', 'DataTypes.DECIMAL(10, 0).ZEROFILL'],
                    ['DECIMAL UNSIGNED', 'DataTypes.DECIMAL.UNSIGNED'],
                ]) {
                    assert.equal((await typeOf(dialect, type)).text, e, `${dialect} ${type}`)
                }
            }
        })

        it('[對照] S1 整數之unsigned、zerofill與長度不變', async function() {
            assert.equal((await typeOf('mysql', 'INT(11) UNSIGNED ZEROFILL')).text, 'DataTypes.INTEGER(11).UNSIGNED.ZEROFILL')
            assert.equal((await typeOf('mysql', 'INT(11)')).text, 'DataTypes.INTEGER(11)')
        })

        it('S1 產生之DECIMAL於sequelize各方言之型別文字與資料庫之宣告相同', async function() {
            for (let [type, e] of [['NUMERIC(10,2)', 'DECIMAL(10,2)'], ['NUMERIC(2,-3)', 'DECIMAL(2,-3)'], ['NUMERIC(3,5)', 'DECIMAL(3,5)'], ['DECIMAL(5)', 'DECIMAL(5)']]) {
                let { text } = await typeOf('sqlite', type)
                let m = /^DataTypes\.DECIMAL\((-?\d+)(?:, (-?\d+))?\)$/.exec(text)
                assert.ok(m, text)
                let args = [m[1], m[2]].filter((v) => v !== undefined).map(Number)
                assert.equal(Sequelize.DECIMAL(...args).toSql(), e, type)
            }
        })
    })

    describe('S2 沒有精度者', function() {

        it('S2 postgres不限精度之numeric(查得之精度為null): DataTypes.DECIMAL, 回傳之type維持NUMERIC', async function() {
            let r = await typeOf('postgres', 'NUMERIC', [null, null])
            assert.equal(r.text, 'DataTypes.DECIMAL')
            assert.equal(r.type, 'NUMERIC')
        })

        it('[對照] S2 sqlite之裸DECIMAL為DataTypes.DECIMAL, 裸NUMERIC維持DataTypes.DOUBLE(括號內不是數字者同裸NUMERIC)', async function() {
            for (let [type, e] of [
                ['DECIMAL', 'DataTypes.DECIMAL'],
                ['decimal', 'DataTypes.DECIMAL'],
                ['NUMERIC', 'DataTypes.DOUBLE'],
                ['numeric', 'DataTypes.DOUBLE'],
                ['NUMERIC(a)', 'DataTypes.DOUBLE'],
                ['DOUBLE PRECISION', 'DataTypes.DOUBLE'],
            ]) {
                assert.equal((await typeOf('sqlite', type)).text, e, type)
            }
        })

        it('S2 sqlite之裸DEC為DataTypes.DECIMAL; 只是以dec起首之其他型別名稱不是小數', async function() {
            assert.equal((await typeOf('sqlite', 'DEC')).text, 'DataTypes.DECIMAL')
            assert.equal((await typeOf('sqlite', 'DECK(3)')).text, '"DECK(3)"')
        })
    })

    describe('S3 postgres、mssql之精度查詢', function() {

        it('S3 查得之精度併入回傳之type與模型之DECIMAL(小數位含0、負值、大於精度者)', async function() {
            for (let dialect of ['postgres', 'mssql']) {
                for (let [name, prec, type, text] of [
                    ['NUMERIC', [10, 2], 'NUMERIC(10,2)', 'DataTypes.DECIMAL(10, 2)'],
                    ['NUMERIC', [38, 10], 'NUMERIC(38,10)', 'DataTypes.DECIMAL(38, 10)'],
                    ['NUMERIC', [18, 0], 'NUMERIC(18,0)', 'DataTypes.DECIMAL(18, 0)'],
                    ['DECIMAL', [5, 0], 'DECIMAL(5,0)', 'DataTypes.DECIMAL(5, 0)'],
                    ['NUMERIC', [2, -3], 'NUMERIC(2,-3)', 'DataTypes.DECIMAL(2, -3)'],
                    ['NUMERIC', [3, 5], 'NUMERIC(3,5)', 'DataTypes.DECIMAL(3, 5)'],
                ]) {
                    let r = await typeOf(dialect, name, prec)
                    assert.equal(r.type, type, `${dialect} ${type}`)
                    assert.equal(r.text, text, `${dialect} ${type}`)
                }
            }
        })

        it('S3 每張有小數欄之表恰查一次(多個小數欄亦同), 沒有小數欄之表不查; 其餘方言一律不查', async function() {
            let desc = {
                t1: mk([['a', col('NUMERIC')], ['b', col('DECIMAL')], ['c', col('TEXT')]]),
                t2: mk([['a', col('INTEGER')], ['b', col('DOUBLE PRECISION')], ['c', col('MONEY')]]),
                t3: mk([['a', col('NUMERIC')]]),
            }
            let onQuery = (sql) => (isPrecision(sql) ? ['a', 'b'].map((k) => ({ column_name: k, numeric_precision: 9, numeric_scale: 3 })) : [])
            for (let dialect of ['postgres', 'mssql']) {
                let tables = ['t1', 't2', 't3'].map((n) => (dialect === 'mssql' ? { tableName: n, schema: 'dbo' } : n))
                let r = await inject({ dialect, tables, desc: structuredClone(desc), onQuery })
                assert.equal(r.err, null)
                let qs = r.sqls.filter(isPrecision)
                assert.equal(qs.length, 2, dialect)
                //以SELECT送出才得到列之陣列(未給type者sequelize回傳[列, 附帶資訊])
                assert.deepEqual(r.opts.filter((o, i) => isPrecision(r.sqls[i])), [{ type: 'SELECT', raw: true }, { type: 'SELECT', raw: true }], dialect)
                assert.deepEqual(['t1', 't2', 't3'].map((n) => qs.filter((s) => s.endsWith(`TABLE_NAME = '${n}'`)).length), [1, 0, 1], dialect)
                assert.deepEqual(['a', 'b', 'c'].map((k) => r.tables.t1[k].type), ['NUMERIC(9,3)', 'DECIMAL(9,3)', 'TEXT'], dialect)
                assert.deepEqual(['a', 'b', 'c'].map((k) => r.tables.t2[k].type), ['INTEGER', 'DOUBLE PRECISION', 'MONEY'], dialect)
            }
            for (let dialect of ['mysql', 'mariadb']) {
                let r = await inject({ dialect, tables: ['t1'], desc: { t1: mk([['a', col('DECIMAL')]]) } })
                assert.equal(r.err, null)
                assert.equal(r.sqls.filter(isPrecision).length, 0, dialect)
                assert.equal(typeText(r.text.t1), 'DataTypes.DECIMAL', dialect)
            }
        })

        it('S3 欄名為任意文字(含__proto__、大小寫不同之兩欄): 各取自己之精度', async function() {
            let names = ['__proto__', 'constructor', 'A', 'a', 'x\'y', '金 額']
            let fields = {}
            for (let n of names) {
                Object.defineProperty(fields, n, { value: col('NUMERIC'), enumerable: true, writable: true, configurable: true })
            }
            let rows = names.map((n, i) => ({ column_name: n, numeric_precision: 10 + i, numeric_scale: i }))
            let r = await inject({ dialect: 'postgres', tables: ['t'], desc: { t: fields }, onQuery: (sql) => (isPrecision(sql) ? rows : []) })
            assert.equal(r.err, null, String(r.err && r.err.message))
            assert.deepEqual(names.map((n) => Object.getOwnPropertyDescriptor(r.tables.t, n).value.type), names.map((n, i) => `NUMERIC(${10 + i},${i})`))
        })

        it('S3 查詢失敗: 以該錯誤拒絕, 不產生模型文字', async function() {
            for (let dialect of ['postgres', 'mssql']) {
                let e = new Error('precision query failed')
                let r = await inject({
                    dialect,
                    tables: [dialect === 'mssql' ? { tableName: 't', schema: 'dbo' } : 't'],
                    desc: { t: mk([['c', col('NUMERIC')]]) },
                    onQuery: (sql) => (isPrecision(sql) ? Promise.reject(e) : []),
                })
                assert.ok(r.err === e, dialect)
                assert.equal(r.text, undefined, dialect)
            }
        })

        it('S3 查詢結果沒有該欄: 以固定訊息拒絕(不含表名與欄名), 不寫成沒有精度', async function() {
            for (let rows of [[], [{ column_name: 'other', numeric_precision: 10, numeric_scale: 2 }]]) {
                let r = await inject({
                    dialect: 'postgres',
                    tables: ['secret_t'],
                    desc: { secret_t: mk([['secret_c', col('NUMERIC')]]) },
                    onQuery: (sql) => (isPrecision(sql) ? rows : []),
                })
                assert.ok(r.err instanceof AutoSequelize.FixedMsg)
                assert.equal(r.err.message, 'invalid precision list: no precision found for a decimal column, no model file written')
                assert.equal(r.text, undefined)
            }
        })

        it('S3 查詢文字: 檢視表與欄之名稱為大寫, 結果之欄名固定, 負小數位還原, 表名與schema為該方言之字串字面值', function() {
            for (let [dialect, t, s, tail] of [
                ['postgres', 'o\'k', 's\'1', 'WHERE TABLE_SCHEMA = \'s\'\'1\' AND TABLE_NAME = \'o\'\'k\''],
                ['postgres', 'a\\b', 's 1', 'WHERE TABLE_SCHEMA = \'s 1\' AND TABLE_NAME = E\'a\\\\b\''],
                ['mssql', 'o\'k', 's\'1', 'WHERE TABLE_SCHEMA = \'s\'\'1\' AND TABLE_NAME = \'o\'\'k\''],
                ['mssql', '金額', '綱要', 'WHERE TABLE_SCHEMA = N\'綱要\' AND TABLE_NAME = N\'金額\''],
            ]) {
                let sql = dialects[dialect].getPrecisionQuery(t, s).replace(/\s+/g, ' ')
                assert.equal(sql, `SELECT COLUMN_NAME AS column_name, NUMERIC_PRECISION AS numeric_precision, CASE WHEN NUMERIC_SCALE > 1000 THEN NUMERIC_SCALE - 2048 ELSE NUMERIC_SCALE END AS numeric_scale FROM INFORMATION_SCHEMA.COLUMNS ${tail}`)
            }
        })
    })

    describe('S4 sqlite實檔', function() {

        it('S4 各寫法之小數欄: 模型之type、回傳之type(宣告之原文)', async function() {
            let decls = [
                ['a', 'DECIMAL(10,2)', 'DataTypes.DECIMAL(10,2)'],
                ['b', 'numeric( 10 , 2 )', 'DataTypes.DECIMAL(10,2)'],
                ['c', 'DECIMAL(5)', 'DataTypes.DECIMAL(5)'],
                ['d', 'NUMERIC(38,10)', 'DataTypes.DECIMAL(38,10)'],
                ['e', 'DEC(7,3)', 'DataTypes.DECIMAL(7,3)'],
                ['f', 'DECIMAL', 'DataTypes.DECIMAL'],
                ['g', 'NUMERIC', 'DataTypes.DOUBLE'],
                ['h', 'NUMERIC(2,-3)', 'DataTypes.DECIMAL(2,-3)'],
            ]
            let g = await gen(path.join(dir, 'decl'), [`CREATE TABLE t (id INTEGER PRIMARY KEY, ${decls.map(([k, t]) => `${qi(k)} ${t}`).join(', ')})`])
            assert.equal(g.state, 'resolved', String(g.rej))
            let m = g.models['t.js']
            assert.ok(m.ok)
            assert.deepEqual(decls.map(([k]) => m.attrs[k].type), decls.map(([, , e]) => e))
            assert.equal(g.res.tables.t.a.type, 'DECIMAL(10,2)')
        })
    })

    describe('S5 typescript之型別對照', function() {

        it('[對照] S5 DECIMAL(含帶精度、UNSIGNED者)為number', function() {
            for (let t of ['DataTypes.DECIMAL', 'DataTypes.DECIMAL(5)', 'DataTypes.DECIMAL(10, 2)', 'DataTypes.DECIMAL(10, 2).UNSIGNED.ZEROFILL']) {
                assert.equal(tsHelper.def.getMemberDefinition('\t', 'c', t, true), '\n\tc?:number;', t)
            }
        })
    })
})
