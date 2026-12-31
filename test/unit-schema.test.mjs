import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import Sequelize from 'sequelize'
import AutoSequelize from '../src/auto-sequelize.js'
import dialects from '../src/dialects.js'
import was from '../src/WAutoSequelize.mjs'
import { loadModel, exec } from './tools/modelVm.mjs'
import { mk, col, inject } from './tools/injectDesc.mjs'
import { patch } from './tools/diagFixture.mjs'


//rulebook R20: 一個資料庫含多個schema之方言(postgres、mssql).
//  表清單、描述、外鍵查詢與精度查詢皆限於同一schema: 依序為表清單所給者、opt.schema、預設(postgres為public, mssql為dbo);
//  外鍵之目標表在另一schema者, references之model為{ tableName, schema }, 不寫成本schema之同名表;
//  opt.schema給了而不是有內容之字串者於連線前拒絕; 其餘方言忽略其值
//案名以[對照]起首者為守既有行為之案(修前即為綠)

let dir = path.resolve('./test/_tmp/unit-schema')

let isPrecision = (sql) => sql.includes('NUMERIC_PRECISION')
let isTables = (sql) => /information_schema\.tables/i.test(sql)
let isFk = (sql) => /pg_constraint|TABLE_CONSTRAINTS|KEY_COLUMN_USAGE/i.test(sql)

//norm, 查詢文字之空白併為一個
let norm = (sql) => sql.replace(/\s+/g, ' ').trim()

//plain, vm內之物件轉為本context之物件(供deepEqual)
let plain = (v) => JSON.parse(JSON.stringify(v))

//fkRow, 外鍵查詢之一列(postgres、mssql之形狀)
function fkRow(dialect, ex = {}) {
    let kind = dialect === 'postgres' ? { contype: 'f', extra: null } : { constraint_type: 'FOREIGN KEY', is_identity: false }
    return { constraint_name: 'fk1', source_schema: 's1', source_table: 't', source_column: 'c', target_schema: 's1', target_table: 'p', target_column: 'id', ...kind, ...ex }
}

//listOf, 該方言showAllTables之元素
let listOf = (dialect, t, s) => (dialect === 'mssql' ? { tableName: t, schema: s } : t)


describe('unit-schema (R20 多個schema之資料庫)', function() {
    //注入之案為毫秒級; 時限取20秒使callback不被呼叫之缺陷現形為紅案
    this.timeout(20000)

    after(function() {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    })

    describe('H1 查詢所用之schema', function() {

        it('H1 postgres: 外鍵與精度查詢之schema為opt.schema, 未給者為public(不是資料庫名稱)', async function() {
            for (let [opt, s] of [[{}, 'public'], [{ schema: 'other' }, 'other']]) {
                let r = await inject({
                    dialect: 'postgres',
                    tables: ['t'],
                    desc: { t: mk([['c', col('NUMERIC')]]) },
                    opt,
                    onQuery: (sql) => (isTables(sql) ? ['t'] : isPrecision(sql) ? [{ column_name: 'c', numeric_precision: 4, numeric_scale: 1 }] : []),
                })
                assert.equal(r.err, null, String(r.err && r.err.message))
                let fk = r.sqls.filter(isFk)
                assert.equal(fk.length, 1)
                assert.ok(norm(fk[0]).endsWith(`n.nspname = '${s}' AND t.relname = 't') ORDER BY (o.contype = 'f'), k.ord DESC, o.oid`), norm(fk[0]))
                let pr = r.sqls.filter(isPrecision)
                assert.equal(pr.length, 1)
                assert.ok(norm(pr[0]).endsWith(`WHERE TABLE_SCHEMA = '${s}' AND TABLE_NAME = 't'`), norm(pr[0]))
            }
        })

        it('H1 mssql: 外鍵與精度查詢之schema為表清單所給之各表schema; 清單未給者為opt.schema, 再為dbo', async function() {
            let desc = () => ({ t1: mk([['c', col('DECIMAL')]]), t2: mk([['c', col('DECIMAL')]]) })
            let onQuery = (sql) => (isPrecision(sql) ? [{ column_name: 'c', numeric_precision: 4, numeric_scale: 1 }] : [])
            let ends = (r, t, s) => {
                assert.equal(r.sqls.filter((q) => isFk(q) && norm(q).endsWith(`ccu.TABLE_SCHEMA = '${s}' AND ccu.TABLE_NAME = '${t}'`)).length, 1, `外鍵 ${s}.${t}`)
                assert.equal(r.sqls.filter((q) => isPrecision(q) && norm(q).endsWith(`TABLE_SCHEMA = '${s}' AND TABLE_NAME = '${t}'`)).length, 1, `精度 ${s}.${t}`)
            }
            let r = await inject({ dialect: 'mssql', tables: [{ tableName: 't1', schema: 'dbo' }, { tableName: 't2', schema: 'other' }], desc: desc(), onQuery })
            assert.equal(r.err, null, String(r.err && r.err.message))
            ends(r, 't1', 'dbo')
            ends(r, 't2', 'other')
            let r2 = await inject({ dialect: 'mssql', tables: [{ tableName: 't1' }], desc: desc(), onQuery })
            assert.equal(r2.err, null)
            ends(r2, 't1', 'dbo')
            let r3 = await inject({ dialect: 'mssql', tables: [], desc: desc(), opt: { schema: 's3' }, onQuery: (sql) => (isTables(sql) ? ['t1'] : onQuery(sql)) })
            assert.equal(r3.err, null)
            ends(r3, 't1', 's3')
        })

        it('[對照] H1 mysql、mariadb: 外鍵查詢之schema仍為資料庫名稱(表清單之schema不影響)', async function() {
            for (let dialect of ['mysql', 'mariadb']) {
                let r = await inject({ dialect, tables: [{ tableName: 't', schema: 'other' }], desc: { t: mk([['c', col('INT(11)')]]) } })
                assert.equal(r.err, null)
                assert.ok(norm(r.sqls[0]).endsWith('K.TABLE_NAME = \'t\' AND K.CONSTRAINT_SCHEMA = \'db1\';'), norm(r.sqls[0]))
            }
        })

        it('H1 opt.schema給了者: postgres與mssql只列該schema之表並以它描述; 未給者由sequelize列表, 描述不帶schema', async function() {
            for (let dialect of ['postgres', 'mssql']) {
                let desc = { t1: mk([['c', col('INTEGER')]]) }
                let r = await inject({ dialect, tables: [listOf(dialect, 'unused', 'dbo')], desc, opt: { schema: 's\'1' }, onQuery: (sql) => (isTables(sql) ? [listOf(dialect, 't1', 's\'1')] : []) })
                assert.equal(r.err, null, String(r.err && r.err.message))
                assert.deepEqual(r.describes, [['t1', 's\'1']], dialect)
                assert.deepEqual(Object.keys(r.text), ['t1'], dialect)
                let q = r.sqls.filter(isTables)
                assert.equal(q.length, 1, dialect)
                assert.ok(/table_schema = 's''1'/i.test(q[0]), q[0])
                let r2 = await inject({ dialect, tables: [listOf(dialect, 't1', 'dbo')], desc })
                assert.equal(r2.err, null)
                assert.deepEqual(r2.describes, [['t1', undefined]], dialect)
                assert.equal(r2.sqls.filter(isTables).length, 0, dialect)
            }
        })

        it('H1 mssql之建表清單查詢: 只列基底表, 欄名同sequelize之查詢(其結果由sequelize轉為{ tableName, schema }), schema為字串字面值', function() {
            assert.equal(dialects.mssql.showTablesQuery('dbo'), 'SELECT TABLE_NAME, TABLE_SCHEMA FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE = \'BASE TABLE\' AND TABLE_SCHEMA = \'dbo\';')
            assert.ok(dialects.mssql.showTablesQuery('o\'k').endsWith('TABLE_SCHEMA = \'o\'\'k\';'))
            assert.ok(dialects.mssql.showTablesQuery('綱要').endsWith('TABLE_SCHEMA = N\'綱要\';'))
        })

        it('H1 mssql給了opt.schema: 另一schema之同名表不在清單內, 不以同名表拒絕; 未給者仍拒絕(R15)', async function() {
            let desc = { t1: mk([['c', col('INTEGER')]]) }
            let both = [{ tableName: 't1', schema: 'dbo' }, { tableName: 't1', schema: 'other' }]
            let r = await inject({ dialect: 'mssql', tables: both, desc, opt: { schema: 'other' }, onQuery: (sql) => (isTables(sql) ? [both[1]] : []) })
            assert.equal(r.err, null, String(r.err && r.err.message))
            let r2 = await inject({ dialect: 'mssql', tables: both, desc })
            assert.ok(r2.err instanceof AutoSequelize.FixedMsg)
        })
    })

    describe('H2 外鍵之目標', function() {

        it('H2 目標表在另一schema: references之model為{ tableName, schema }, 名稱逐字; sequelize據以寫出之參照含該schema', async function() {
            //mssql之schema不含單引號: sequelize之mssql查詢產生器會刪去名稱內之單引號
            for (let [dialect, schema, sql] of [['postgres', 'o\'k', '"o\'k"."pa r"'], ['mssql', 'o k', '[o k].[pa r]']]) {
                let r = await inject({
                    dialect,
                    tables: [listOf(dialect, 't', 's1')],
                    desc: { t: mk([['c', col('INTEGER')]]) },
                    opt: { schema: 's1' },
                    onQuery: (q) => (isTables(q) ? [listOf(dialect, 't', 's1')] : isFk(q) ? [fkRow(dialect, { target_schema: schema, target_table: 'pa r' })] : []),
                })
                assert.equal(r.err, null, String(r.err && r.err.message))
                let m = loadModel(r.text.t)
                assert.ok(m.ok, String(m.err && m.err.message))
                assert.deepEqual(plain(m.attrs.c.references), { model: { tableName: 'pa r', schema }, key: 'id' }, dialect)
                //以同一版本之sequelize組出該欄之參照(postgres與mssql之查詢產生器不需連線)
                let seq = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false })
                let QG = (await import(`sequelize/lib/dialects/${dialect}/query-generator`)).default
                let qg = new QG({ sequelize: seq, _dialect: { ...seq.dialect, supports: { ...seq.dialect.supports, schemas: true }, name: dialect } })
                assert.equal(qg.quoteTable(plain(m.attrs.c.references).model), sql, dialect)
            }
        })

        it('[對照] H2 目標表在同一schema: references之model為表名字串', async function() {
            for (let dialect of ['postgres', 'mssql']) {
                let r = await inject({
                    dialect,
                    tables: [listOf(dialect, 't', 's1')],
                    desc: { t: mk([['c', col('INTEGER')]]) },
                    onQuery: (q) => (isFk(q) ? [fkRow(dialect)] : []),
                })
                assert.equal(r.err, null)
                assert.deepEqual(plain(loadModel(r.text.t).attrs.c.references), { model: 'p', key: 'id' }, dialect)
            }
        })

        it('[對照] H2 mysql、mariadb: 目標在另一資料庫者維持表名字串', async function() {
            for (let dialect of ['mysql', 'mariadb']) {
                let row = { constraint_name: 'fk', source_schema: 'db1', source_table: 'db1', source_column: 'c', target_schema: 'db2', target_table: 'p', target_column: 'id', extra: '', column_key: 'MUL' }
                let r = await inject({ dialect, tables: ['t'], desc: { t: mk([['c', col('INT(11)')]]) }, onQuery: () => [row] })
                assert.equal(r.err, null)
                assert.deepEqual(plain(loadModel(r.text.t).attrs.c.references), { model: 'p', key: 'id' }, dialect)
            }
        })

        it('[對照] H2 mssql多欄外鍵: 各欄寫出自己對應之目標欄(查詢已一一對應, 每欄一列)', async function() {
            let rows = [fkRow('mssql', { source_column: 'x', target_column: 'a' }), fkRow('mssql', { source_column: 'y', target_column: 'b' })]
            let r = await inject({ dialect: 'mssql', tables: [{ tableName: 't', schema: 's1' }], desc: { t: mk([['x', col('INTEGER')], ['y', col('INTEGER')]]) }, onQuery: (q) => (isFk(q) ? rows : []) })
            assert.equal(r.err, null)
            let m = loadModel(r.text.t)
            assert.deepEqual(['x', 'y'].map((k) => plain(m.attrs[k].references)), [{ model: 'p', key: 'a' }, { model: 'p', key: 'b' }])
        })
    })

    describe('H3 外鍵查詢文字', function() {

        it('H3 mssql: 物件以schema加名稱解析, 目標逐欄取自sys.foreign_key_columns, 不以UNIQUE_CONSTRAINT_NAME連接(多欄會兩兩交叉)', function() {
            let sql = norm(dialects.mssql.getForeignKeysQuery('t', 's1'))
            for (let s of [
                'c.object_id = OBJECT_ID(QUOTENAME(ccu.TABLE_SCHEMA) + \'.\' + QUOTENAME(ccu.TABLE_NAME))',
                'LEFT JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id = OBJECT_ID(QUOTENAME(ccu.CONSTRAINT_SCHEMA) + \'.\' + QUOTENAME(ccu.CONSTRAINT_NAME)) AND fkc.parent_column_id = c.column_id',
                'ON ccu.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA AND ccu.CONSTRAINT_NAME = tc.CONSTRAINT_NAME',
                'ccu.TABLE_SCHEMA AS source_schema',
                'OBJECT_SCHEMA_NAME(fkc.referenced_object_id) AS target_schema',
                'OBJECT_NAME(fkc.referenced_object_id) AS target_table',
                'COL_NAME(fkc.referenced_object_id, fkc.referenced_column_id) AS target_column',
            ]) {
                assert.ok(sql.includes(s), s)
            }
            assert.ok(!/UNIQUE_CONSTRAINT_NAME/i.test(sql))
        })

        it('H3 postgres: 自動編號欄之預設值以pg_get_expr取得(PostgreSQL 12起沒有adsrc欄)', function() {
            let sql = norm(dialects.postgres.getForeignKeysQuery('t', 's1'))
            assert.ok(sql.includes('pg_catalog.pg_get_expr(d.adbin, d.adrelid) AS extra'))
            assert.ok(!sql.includes('adsrc'))
        })

        it('H3 mysql、mariadb: 與COLUMNS之連接含TABLE_SCHEMA(未以真實伺服器驗證, 只驗查詢文字)', function() {
            for (let dialect of ['mysql', 'mariadb']) {
                let sql = norm(dialects[dialect].getForeignKeysQuery('t', 'db1'))
                assert.ok(sql.includes('LEFT JOIN INFORMATION_SCHEMA.COLUMNS AS C ON C.TABLE_SCHEMA = K.TABLE_SCHEMA AND C.TABLE_NAME = K.TABLE_NAME AND C.COLUMN_NAME = K.COLUMN_NAME WHERE'), sql)
            }
        })

        it('H3 mysql之查詢列: 只給本資料庫之列者不為自動編號欄; 外鍵欄自己為auto_increment者, autoIncrement與references皆寫出', async function() {
            let own = { constraint_name: 'fk', source_schema: 'db1', source_table: 'db1', source_column: 'c', target_schema: 'db1', target_table: 'p', target_column: 'id', extra: '', column_key: 'MUL' }
            let desc = () => ({ t: mk([['c', col('INT(11)')]]) })
            let r = await inject({ dialect: 'mysql', tables: ['t'], desc: desc(), onQuery: () => [own] })
            let c = loadModel(r.text.t).attrs.c
            assert.deepEqual([plain(c.references), c.autoIncrement, c.unique], [{ model: 'p', key: 'id' }, undefined, undefined])
            let r2 = await inject({ dialect: 'mysql', tables: ['t'], desc: desc(), onQuery: () => [own, { ...own, extra: 'auto_increment' }] })
            let c2 = loadModel(r2.text.t).attrs.c
            assert.deepEqual([plain(c2.references), c2.autoIncrement], [{ model: 'p', key: 'id' }, true])
        })
    })

    describe('H4 公開介面之opt.schema', function() {

        let db = path.join(dir, 'a.sqlite')
        let base = () => ({ database: 'd', username: 'u', password: 'p', port: 1, host: '127.0.0.1', directory: '' })

        before(async function() {
            fs.mkdirSync(dir, { recursive: true })
            await exec(db, ['CREATE TABLE t (id INTEGER PRIMARY KEY)'])
        })

        //spyRun, 不連線而取得WAutoSequelize交給AutoSequelize之options: 覆寫run, 直接以空結果完成;
        //postgres之驅動pg不在開發依賴內而sequelize於建構時即載入, 故只對它回空物件, 其餘驅動照常載入
        async function spyRun(opt) {
            let got = null
            let cm = new Sequelize({ dialect: 'sqlite', storage: ':memory:', logging: false }).connectionManager
            let proto = Object.getPrototypeOf(Object.getPrototypeOf(cm))
            assert.ok(Object.hasOwn(proto, '_loadDialectModule'), 'sequelize之連線管理器改版, 替身無法接上')
            let load = proto._loadDialectModule
            let restoreLoad = patch(proto, '_loadDialectModule', function(name) {
                return name === 'pg' ? {} : load.call(this, name)
            })
            let restore = patch(AutoSequelize.prototype, 'run', function(cb) {
                got = this.options
                cb(null)
            })
            try {
                await was(opt)
            }
            finally {
                restore()
                restoreLoad()
            }
            return got
        }

        it('H4 給了而不是有內容之字串: 任何資料庫種類皆以固定訊息拒絕(不回顯), 先於建立連線', async function() {
            let runs = 0
            let restore = patch(AutoSequelize.prototype, 'run', function(cb) {
                runs++
                cb(null)
            })
            try {
                for (let dialect of ['postgres', 'mssql', 'mysql', 'mariadb', 'sqlite']) {
                    for (let v of ['', 0, 5, false, true, {}, [], ['public'], NaN, () => {}]) {
                        await assert.rejects(was({ ...base(), dialect, schema: v }), (e) => {
                            assert.equal(e, 'invalid opt.schema: must be a non-empty string', `${dialect} ${String(v)}`)
                            return true
                        })
                    }
                }
            }
            finally {
                restore()
            }
            assert.equal(runs, 0)
        })

        it('H4 postgres、mssql: 給了者逐字傳入, 未給與null者不傳(選項內沒有此鍵)', async function() {
            for (let dialect of ['postgres', 'mssql']) {
                assert.equal((await spyRun({ ...base(), dialect, schema: 'my schema' })).schema, 'my schema', dialect)
                for (let ex of [{}, { schema: undefined }, { schema: null }]) {
                    assert.equal(Object.hasOwn(await spyRun({ ...base(), dialect, ...ex }), 'schema'), false, dialect)
                }
            }
        })

        it('[對照] H4 sqlite: 忽略所給之schema, 產出與未給者相同', async function() {
            let opt = { ...base(), database: db, storage: db, dialect: 'sqlite' }
            assert.equal(Object.hasOwn(await spyRun({ ...opt, schema: 's1' }), 'schema'), false)
            let a = await was({ ...opt, schema: 's1' })
            let b = await was(opt)
            assert.deepEqual(a, b)
            assert.deepEqual(Object.keys(a.tables), ['t'])
        })
    })
})
