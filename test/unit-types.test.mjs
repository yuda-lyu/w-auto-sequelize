import assert from 'assert/strict'
import Sequelize from 'sequelize'
import tsHelper from '../src/ts-helper.js'
import dialects from '../src/dialects.js'
import { loadModel, genText } from './tools/modelVm.mjs'
import { mk, col, inject } from './tools/injectDesc.mjs'
import AutoSequelize from '../src/auto-sequelize.js'
import fs from 'fs'
import path from 'path'


//rulebook R23(型別對照)、R19(小數)、R16(外鍵)、R25(自動編號): 各方言之型別文字寫成模型檔之型別運算式, typescript之欄位型別取自同一運算式.
//  postgres之陣列與自訂型別之全名取自另一次查詢(見dialects之getColumnsQuery); mysql與mariadb未以真實伺服器驗證
//案名以[對照]起首者為守既有行為之案(修前即為綠)

let dir = path.resolve('./test/_tmp/unit-types')
let DIALECTS = ['mysql', 'mariadb', 'postgres', 'mssql', 'sqlite']

//plain, vm內之物件轉為本context之物件(供deepEqual)
let plain = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)))

//srcType, 模型檔內各欄之type之原文(未經替身, 使ARRAY之元素、字串與DataTypes可分辨)
let srcTypes = (text) => [...text.matchAll(/^\t\t\ttype: (.*?),?$/gm)].map((m) => m[1])

//typesOf, 一個方言之多個型別(各為一欄)寫成之型別運算式; sqlite以實檔產生, 其餘以注入之描述
async function typesOf(dialect, types) {
    if (dialect === 'sqlite') {
        let r = await genText(AutoSequelize, dir, [`CREATE TABLE t (${types.map((t, i) => `c${i} ${t}`).join(', ')})`])
        assert.equal(r.err, null, String(r.err))
        return srcTypes(r.text.t)
    }
    let r = await inject({
        dialect,
        tables: dialect === 'mssql' || dialect === 'mariadb' ? [{ tableName: 't', schema: 's' }] : ['t'],
        desc: { t: mk(types.map((t, i) => [`c${i}`, col(t)])) },
        onQuery: (sql) => (sql.includes('NUMERIC_PRECISION') ? types.map((t, i) => ({ column_name: `c${i}`, numeric_precision: null, numeric_scale: null })) : []),
    })
    assert.equal(r.err, null, String(r.err && r.err.message))
    assert.ok(loadModel(r.text.t).ok)
    return srcTypes(r.text.t)
}

//pgOf, postgres之一欄: 描述為desc, 型別全名為type; 回傳{ src: 型別原文, table: 回傳之tables內該欄, text }
async function pgOf(type, desc) {
    let r = await inject({ dialect: 'postgres', tables: ['t'], desc: { t: mk([['c', desc]]) }, raw: { t: { c: [type, null] } } })
    assert.equal(r.err, null, String(r.err && r.err.message))
    let m = loadModel(r.text.t)
    assert.ok(m.ok, String(m.err && m.err.message))
    return { src: srcTypes(r.text.t)[0], table: r.tables.t.c, text: r.text.t, sqls: r.sqls }
}


describe('unit-types (R23 型別對照)', function() {
    this.timeout(20000)

    after(function() {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    })

    describe('T1 UNSIGNED與ZEROFILL(五種方言 × 各數值型別)', function() {

        let types = ['INTEGER', 'INT(11)', 'SMALLINT', 'MEDIUMINT(9)', 'TINYINT(3)', 'BIGINT', 'DECIMAL', 'DECIMAL(10,2)', 'DEC(5)', 'NUMERIC(8,3)', 'FLOAT', 'FLOAT(7,4)', 'DOUBLE', 'DOUBLE(7,4)', 'REAL', 'BOOLEAN']
        let suffixes = [' UNSIGNED', ' ZEROFILL', ' UNSIGNED ZEROFILL', ' unsigned']

        it('T1 postgres、mssql、sqlite: 型別文字含UNSIGNED、ZEROFILL者皆不附加, 其餘部分與沒有修飾者相同', async function() {
            for (let dialect of ['postgres', 'mssql', 'sqlite']) {
                //sqlite之括號後不得再有文字(語法錯誤), 故只驗不帶括號者
                let ts = dialect === 'sqlite' ? types.filter((t) => !t.includes('(')) : types
                for (let sfx of suffixes) {
                    let got = await typesOf(dialect, ts.map((t) => t + sfx))
                    assert.equal(got.length, ts.length)
                    got.forEach((s, i) => assert.ok(!/\.UNSIGNED|\.ZEROFILL/.test(s), `${dialect} ${ts[i]}${sfx}: ${s}`))
                }
            }
            //有對應之型別為DataTypes, 只少了修飾
            assert.deepEqual(await typesOf('sqlite', ['INTEGER UNSIGNED', 'SMALLINT UNSIGNED ZEROFILL', 'DECIMAL UNSIGNED', 'NUMERIC ZEROFILL', 'BIGINT UNSIGNED', 'FLOAT UNSIGNED', 'REAL UNSIGNED']),
                ['DataTypes.INTEGER', 'DataTypes.INTEGER', 'DataTypes.DECIMAL', 'DataTypes.DOUBLE', 'DataTypes.BIGINT', 'DataTypes.FLOAT', 'DataTypes.REAL'])
        })

        it('T1 mysql、mariadb: 整數、小數與帶位數之浮點數附加, 載入後為無號之DataTypes', async function() {
            for (let dialect of ['mysql', 'mariadb']) {
                assert.deepEqual(await typesOf(dialect, ['INT(11) UNSIGNED', 'SMALLINT(5) UNSIGNED ZEROFILL', 'TINYINT(3) ZEROFILL', 'DECIMAL(10,2) UNSIGNED', 'DECIMAL(10,2) UNSIGNED ZEROFILL', 'FLOAT(7,4) UNSIGNED', 'DOUBLE(7,4) UNSIGNED ZEROFILL']),
                    ['DataTypes.INTEGER(11).UNSIGNED', 'DataTypes.INTEGER(5).UNSIGNED.ZEROFILL', 'DataTypes.INTEGER(3).ZEROFILL', 'DataTypes.DECIMAL(10, 2).UNSIGNED', 'DataTypes.DECIMAL(10, 2).UNSIGNED.ZEROFILL', 'DataTypes.FLOAT(7, 4).UNSIGNED', 'DataTypes.DOUBLE(7, 4).UNSIGNED.ZEROFILL'], dialect)
            }
        })
    })

    describe('T2 貨幣、日期、位元與帶位數之浮點數', function() {

        it('T2 MONEY為DECIMAL(19, 4)、SMALLMONEY為DECIMAL(10, 4)、SMALLDATETIME為DATE; postgres之money讀回為含貨幣符號之文字, 維持型別名稱', async function() {
            for (let dialect of ['mssql', 'sqlite', 'mysql', 'mariadb']) {
                assert.deepEqual(await typesOf(dialect, ['MONEY', 'SMALLMONEY', 'SMALLDATETIME', 'money']), ['DataTypes.DECIMAL(19, 4)', 'DataTypes.DECIMAL(10, 4)', 'DataTypes.DATE', 'DataTypes.DECIMAL(19, 4)'], dialect)
            }
            assert.deepEqual(await typesOf('postgres', ['MONEY']), ['"MONEY"'])
            //只認整個型別名稱
            assert.deepEqual(await typesOf('mssql', ['MONEYX', 'SMALLMONEY2']), ['"MONEYX"', '"SMALLMONEY2"'])
        })

        it('T2 bit: mssql之BIT與mysql、mariadb、sqlite之BIT(1)為BOOLEAN; postgres之BIT(1)收發皆為文字(\'0\'、\'1\'), 維持型別名稱; BIT(n)皆維持型別名稱', async function() {
            assert.deepEqual(await typesOf('mssql', ['BIT']), ['DataTypes.BOOLEAN'])
            for (let dialect of ['mysql', 'mariadb', 'sqlite']) {
                assert.deepEqual(await typesOf(dialect, ['BIT(1)', 'BIT(3)']), ['DataTypes.BOOLEAN', '"BIT(3)"'], dialect)
            }
            assert.deepEqual(await typesOf('postgres', ['BIT(1)', 'BIT(3)', 'BOOLEAN']), ['"BIT(1)"', '"BIT(3)"', 'DataTypes.BOOLEAN'])
        })

        it('T2 FLOAT(M,D)、DOUBLE(M,D): mysql、mariadb帶位數; FLOAT(M)與其他方言維持不帶', async function() {
            for (let dialect of ['mysql', 'mariadb']) {
                assert.deepEqual(await typesOf(dialect, ['FLOAT(7,4)', 'float( 7 , 0 )', 'DOUBLE(10,2)', 'FLOAT(24)', 'FLOAT', 'DOUBLE PRECISION']), ['DataTypes.FLOAT(7, 4)', 'DataTypes.FLOAT(7, 0)', 'DataTypes.DOUBLE(10, 2)', 'DataTypes.FLOAT', 'DataTypes.FLOAT', 'DataTypes.DOUBLE'], dialect)
            }
            for (let dialect of ['postgres', 'mssql', 'sqlite']) {
                assert.deepEqual(await typesOf(dialect, ['FLOAT(7,4)', 'FLOAT']), ['DataTypes.FLOAT', 'DataTypes.FLOAT'], dialect)
            }
            assert.deepEqual(await typesOf('sqlite', ['DOUBLE(10,2)']), ['"DOUBLE(10,2)"'])
            //真實之sequelize: 帶位數之型別於建表語句內保有位數
            assert.equal(new Sequelize.DataTypes.FLOAT(7, 4).toSql(), 'FLOAT(7,4)')
        })
    })

    describe('T3 postgres之陣列與自訂型別', function() {

        it('T3 陣列為DataTypes.ARRAY(元素型別), 多維者逐維; 回傳之tables之型別為大寫之全名', async function() {
            for (let [type, exp] of [
                ['integer[]', 'INTEGER'], ['smallint[]', 'INTEGER'], ['bigint[]', 'BIGINT'], ['real[]', 'REAL'], ['double precision[]', 'DOUBLE'], ['boolean[]', 'BOOLEAN'], ['text[]', 'TEXT'], ['date[]', 'DATEONLY'], ['json[]', 'JSON'], ['jsonb[]', 'JSONB'],
                ['numeric[]', 'DECIMAL'], ['numeric(10,2)[]', 'DECIMAL(10, 2)'], ['character varying[]', 'STRING'], ['character varying(20)[]', 'STRING'], ['character(3)[]', 'CHAR(3)'],
                ['time without time zone[]', 'TIME'], ['timestamp with time zone[]', 'DATE'], ['timestamp(3) without time zone[]', 'DATE'],
                ['uuid[]', 'UUID'], ['inet[]', 'INET'], ['cidr[]', 'CIDR'], ['macaddr[]', 'MACADDR'], ['citext[]', 'CITEXT'],
            ]) {
                let r = await pgOf(type, col('ARRAY'))
                assert.equal(r.src, `DataTypes.ARRAY(DataTypes.${exp})`, type)
                assert.equal(r.table.type, type.toUpperCase())
                //元素為真實之sequelize所有之型別
                assert.ok(Sequelize.DataTypes[exp.replace(/\(.*/, '')], exp)
            }
            assert.equal((await pgOf('integer[][]', col('ARRAY'))).src, 'DataTypes.ARRAY(DataTypes.ARRAY(DataTypes.INTEGER))')
        })

        it('T3 元素沒有對應者(列舉、位元、間隔、範圍、bytea、自訂型別、名稱只是起首相同者): 為型別全名之字串(維持原文之大小寫), 內容不成為程式碼', async function() {
            for (let type of ['mood[]', '"My Mood"[]', 'bit(3)[]', 'interval[]', 'int4range[]', 'bytea[]', 'mood[][]', 'integerx[]', 'other.text[]', '"a\');globalThis.X=1;(\'"[]']) {
                let r = await pgOf(type, col('ARRAY'))
                assert.equal(r.src, JSON.stringify(type), type)
                assert.equal(r.table.type, type)
            }
        })

        it('T3 列舉以外之自訂型別(special為空): 不寫成沒有值之ENUM, 為型別名稱之字串(名稱起首同內建型別者亦同); citext、geometry有對應', async function() {
            for (let special of [[], undefined, null]) {
                for (let [type, exp] of [['addr', '"addr"'], ['hstore', '"hstore"'], ['integer_pair', '"integer_pair"'], ['"Text"', '"\\"Text\\""'], ['citext', 'DataTypes.CITEXT'], ['ext.citext', 'DataTypes.CITEXT'], ['citextx', '"citextx"'], ['geometry', 'DataTypes.GEOMETRY'], ['geometry(Point,4326)', 'DataTypes.GEOMETRY'], ['public.geometry', 'DataTypes.GEOMETRY'], ['geometry_dump', '"geometry_dump"']]) {
                    let r = await pgOf(type, col('USER-DEFINED', { special }))
                    assert.equal(r.src, exp, type)
                    assert.equal(r.table.type, type)
                    assert.ok(!r.text.includes('special'))
                }
            }
        })

        it('T3 以陣列為基底之網域(DOMAIN): 為網域名稱之字串(名稱起首或結尾同內建型別者亦同)', async function() {
            for (let type of ['tags', 'list_text', 'integer_list', 'date']) {
                let r = await pgOf(type, col('ARRAY'))
                assert.equal(r.src, JSON.stringify(type), type)
                assert.equal(r.table.type, type)
            }
        })

        it('T3 查無型別全名之自訂型別(special為空): 為描述所給文字之字串, 不寫成沒有值之ENUM', async function() {
            let r = await inject({ dialect: 'postgres', tables: ['t'], desc: { t: mk([['c', col('USER-DEFINED', { special: [] })]]) }, raw: {} })
            assert.equal(r.err, null, String(r.err && r.err.message))
            assert.deepEqual(srcTypes(r.text.t), ['"USER-DEFINED"'])
        })

        it('[對照] T3 列舉(含只有一個值者): 為DataTypes.ENUM(各值), 型別全名不影響', async function() {
            for (let [special, exp] of [[['sad', 'ok'], 'DataTypes.ENUM("sad","ok")'], [['only'], 'DataTypes.ENUM("only")']]) {
                let r = await pgOf('mood', col('USER-DEFINED', { special }))
                assert.equal(r.src, exp)
                assert.equal(r.sqls.length, 1)
            }
        })

        it('T3 同一表內之陣列與一般欄: 只改陣列與自訂型別之欄, 查得之其他列不影響', async function() {
            let r = await inject({
                dialect: 'postgres',
                tables: ['t'],
                desc: { t: mk([['a', col('ARRAY')], ['b', col('INTEGER')], ['c', col('USER-DEFINED', { special: [] })]]) },
                raw: { t: { b: ['integer', null], zz: ['text', null], a: ['text[]', null], c: ['addr', null] } },
            })
            assert.equal(r.err, null, String(r.err && r.err.message))
            assert.deepEqual(srcTypes(r.text.t), ['DataTypes.ARRAY(DataTypes.TEXT)', 'DataTypes.INTEGER', '"addr"'])
            assert.deepEqual(Object.keys(r.tables.t), ['a', 'b', 'c'])
        })

        it('T3 型別全名與預設值原文之查詢: schema與表名為字串字面值, 只取未刪除之欄; mssql之查詢只取有預設值之欄', function() {
            let norm = (s) => s.replace(/\s+/g, ' ')
            let pg = norm(dialects.postgres.getColumnsQuery('o\'t', 's\\1'))
            for (let s of ['a.attname AS column_name', 'pg_catalog.format_type(a.atttypid, a.atttypmod) || repeat(\'[]\', a.attndims - 1) AS column_type', 'pg_catalog.pg_get_expr(d.adbin, d.adrelid) AS column_default', 'd.adrelid = a.attrelid AND d.adnum = a.attnum']) {
                assert.ok(pg.includes(s), s)
            }
            assert.ok(pg.endsWith('WHERE a.attnum > 0 AND NOT a.attisdropped AND n.nspname = E\'s\\\\1\' AND t.relname = \'o\'\'t\''), pg)
            let ms = norm(dialects.mssql.getColumnsQuery('o\'t', '甲'))
            assert.ok(ms.includes('LEFT JOIN sys.default_constraints dc ON dc.object_id = c.default_object_id'), ms)
            assert.ok(ms.endsWith('WHERE c.default_object_id <> 0 AND c.object_id = OBJECT_ID(QUOTENAME(N\'甲\') + \'.\' + QUOTENAME(\'o\'\'t\'))'), ms)
        })
    })

    describe('T4 typescript之欄位型別', function() {

        it('T4 各型別運算式對應之型別; 沒有對應者為any', function() {
            let f = (val, allowNull = false) => tsHelper.def.getMemberDefinition('  ', 'x', val, allowNull)
            for (let [val, exp] of [
                ['DataTypes.BOOLEAN', 'boolean'], ['DataTypes.INTEGER', 'number'], ['DataTypes.INTEGER(11).UNSIGNED', 'number'], ['DataTypes.BIGINT', 'number'], ['DataTypes.REAL', 'number'], ['DataTypes.FLOAT(7, 4)', 'number'], ['DataTypes.DECIMAL(10, 2)', 'number'], ['DataTypes.DOUBLE', 'number'],
                ['DataTypes.STRING(20)', 'string'], ['DataTypes.CHAR(3)', 'string'], ['DataTypes.TEXT', 'string'], ['DataTypes.CITEXT', 'string'], ['DataTypes.ENUM("DataTypes.BOOLEAN","b")', 'string'], ['DataTypes.TIME', 'string'], ['DataTypes.DATEONLY', 'string'], ['DataTypes.DATE', 'Date'], ['DataTypes.UUIDV4', 'string'],
                ['DataTypes.ARRAY(DataTypes.INTEGER)', 'number[]'], ['DataTypes.ARRAY(DataTypes.UUID)', 'string[]'], ['DataTypes.ARRAY(DataTypes.DATE)', 'Date[]'], ['DataTypes.ARRAY(DataTypes.JSONB)', 'any'], ['DataTypes.ARRAY(DataTypes.ARRAY(DataTypes.INTEGER))', 'number[][]'], ['DataTypes.ARRAY(DataTypes.ARRAY(DataTypes.JSON))', 'any'],
                ['DataTypes.JSON', 'any'], ['DataTypes.GEOMETRY', 'any'], ['"DataTypes.INTEGER"', 'any'], ['"VARBINARY"', 'any'], ['', 'any'],
            ]) {
                assert.equal(f(val), `\n  x:${exp};`, val)
                assert.equal(f(val, true), `\n  x?:${exp};`, val)
            }
        })

        it('T4 產出之db.d.ts: 欄位型別取自type屬性, 與其後之屬性(allowNull、comment、unique)無關; 與單表之模型檔所寫之型別一致', async function() {
            let out = path.join(dir, 'ts')
            let r = await genText(AutoSequelize, path.join(dir, 'tsdb'), ['CREATE TABLE t (id INTEGER NOT NULL PRIMARY KEY, a TEXT NOT NULL UNIQUE, b DATETIME, c DECIMAL(10,2) DEFAULT 1, d BOOLEAN NOT NULL, e VARCHAR(9), f BLOB, g DATE, h INTEGER NOT NULL AS (1+1))'], { typescript: true, directory: out })
            assert.equal(r.err, null, String(r.err))
            let dts = fs.readFileSync(path.join(out, 'db.d.ts'), 'utf8')
            let body = /export interface tAttribute \{([^}]*)\}/.exec(dts)[1].trim().split(/\s*\n\s*/)
            assert.deepEqual(body, ['id:number;', 'a:string;', 'b?:Date;', 'c?:number;', 'd:boolean;', 'e?:string;', 'f?:any;', 'g?:string;', 'h:number;'])
            assert.deepEqual(srcTypes(fs.readFileSync(path.join(out, 't.ts'), 'utf8')), ['DataTypes.INTEGER', 'DataTypes.TEXT', 'DataTypes.DATE', 'DataTypes.DECIMAL(10, 2)', 'DataTypes.BOOLEAN', 'DataTypes.STRING(9)', '"BLOB"', 'DataTypes.DATEONLY', 'DataTypes.INTEGER'])
        })
    })

    describe('T5 自動編號欄', function() {

        //fkRow, 外鍵查詢之一列
        let ms = (ex) => ({ constraint_name: 'PK_t', source_schema: 'dbo', source_table: 't', source_column: 'id', target_schema: null, target_table: null, target_column: null, constraint_type: 'PRIMARY KEY', is_identity: true, ...ex })
        let pg = (ex) => ({ constraint_name: 't_pkey', source_schema: 'public', source_table: 't', source_column: 'id', target_schema: null, target_table: null, target_column: null, contype: 'p', extra: 'nextval(\'t_id_seq\'::regclass)', ...ex })

        it('T5 mssql: autoIncrement只寫一次, 為布林true; 兼為外鍵者(兩列, 不論次序)另寫references', async function() {
            let fk = ms({ constraint_name: 'FK_t', target_schema: 'dbo', target_table: 'p', target_column: 'id', constraint_type: 'FOREIGN KEY' })
            for (let [rows, ref] of [[[ms()], undefined], [[ms(), fk], { model: 'p', key: 'id' }], [[fk, ms()], { model: 'p', key: 'id' }]]) {
                let r = await inject({
                    dialect: 'mssql',
                    tables: [{ tableName: 't', schema: 'dbo' }],
                    desc: { t: mk([['id', col('INT', { allowNull: false, primaryKey: true, autoIncrement: true })], ['v', col('INT', { autoIncrement: false })]]) },
                    onQuery: () => rows,
                })
                assert.equal(r.err, null, String(r.err && r.err.message))
                let m = loadModel(r.text.t)
                assert.equal(r.text.t.split('autoIncrement: true').length - 1, 1, r.text.t)
                assert.ok(!r.text.t.includes('autoIncrement: "'), r.text.t)
                assert.deepEqual([m.attrs.id.autoIncrement, m.attrs.id.primaryKey, plain(m.attrs.id.references), m.attrs.v.autoIncrement], [true, true, ref, false])
            }
        })

        it('T5 postgres: 序列之主鍵寫autoIncrement: true一次, 不寫其nextval預設值; 兼為外鍵者另寫references; 不是主鍵之序列欄之預設值為sequelize.literal', async function() {
            let fk = pg({ constraint_name: 't_id_fkey', target_schema: 'public', target_table: 'p', target_column: 'id', contype: 'f' })
            for (let [rows, ref] of [[[pg()], undefined], [[pg(), fk], { model: 'p', key: 'id' }]]) {
                let r = await inject({
                    dialect: 'postgres',
                    tables: ['t'],
                    desc: { t: mk([['id', col('INTEGER', { allowNull: false, primaryKey: true, defaultValue: 'nextval(t_id_seq::regclass)' })], ['n', col('INTEGER', { allowNull: false, defaultValue: 'nextval(t_n_seq::regclass)' })]]) },
                    raw: { t: { id: ['integer', 'nextval(\'t_id_seq\'::regclass)'], n: ['integer', 'nextval(\'t_n_seq\'::regclass)'] } },
                    onQuery: () => rows,
                })
                assert.equal(r.err, null, String(r.err && r.err.message))
                let m = loadModel(r.text.t)
                assert.equal(r.text.t.split('autoIncrement').length - 1, 1, r.text.t)
                assert.deepEqual(plain(m.attrs.id), { type: 'DataTypes.INTEGER', allowNull: false, primaryKey: true, autoIncrement: true, ...(ref ? { references: ref } : {}) })
                assert.deepEqual(plain(m.attrs.n.defaultValue), { literal: 'nextval(\'t_n_seq\'::regclass)' })
            }
        })
    })

    describe('T6 postgres之多欄外鍵', function() {

        it('T6 外鍵查詢: conkey與confkey逐欄對應(unnest … WITH ORDINALITY), 外鍵以外之約束只列第一欄; 外鍵在後而其第一欄在最後', function() {
            let sql = dialects.postgres.getForeignKeysQuery('t', 'public').replace(/\s+/g, ' ')
            for (let s of [
                'LEFT JOIN LATERAL unnest(CASE WHEN o.contype = \'f\' THEN o.conkey ELSE o.conkey[1:1] END, o.confkey) WITH ORDINALITY AS k(src, tgt, ord) ON true',
                'a.attrelid = m.oid AND a.attnum = k.src AND a.attisdropped = false) AS source_column',
                'a.attrelid = f.oid AND a.attnum = k.tgt AND a.attisdropped = false) AS target_column',
                'a.attrelid = o.conrelid AND a.attnum = k.src LIMIT 1)',
            ]) {
                assert.ok(sql.includes(s), `${s}\n${sql}`)
            }
            assert.ok(sql.endsWith('ORDER BY (o.contype = \'f\'), k.ord DESC, o.oid'), sql)
            assert.ok(!/con(f)?key\[1\]/.test(sql), sql)
        })

        it('[對照] T6 查詢給出每欄一列者, 每欄皆有references, 指向各自對應之目標欄', async function() {
            let row = (src, tgt) => ({ constraint_name: 'fk', source_schema: 'public', source_table: 't', source_column: src, target_schema: 'public', target_table: 'p', target_column: tgt, contype: 'f', extra: null })
            let r = await inject({ dialect: 'postgres', tables: ['t'], desc: { t: mk(['a', 'b', 'c'].map((k) => [k, col('INTEGER')])) }, onQuery: () => [row('a', 'y'), row('b', 'x')] })
            assert.equal(r.err, null)
            let m = loadModel(r.text.t)
            assert.deepEqual(['a', 'b', 'c'].map((k) => plain(m.attrs[k].references)), [{ model: 'p', key: 'y' }, { model: 'p', key: 'x' }, undefined])
        })
    })

    it('T0 五種方言皆有外鍵查詢, 其中只有postgres與mssql有型別與預設值原文之查詢', function() {
        for (let d of DIALECTS) {
            assert.equal(typeof dialects[d].getForeignKeysQuery, 'function', d)
            assert.equal(typeof dialects[d].getColumnsQuery, d === 'postgres' || d === 'mssql' ? 'function' : 'undefined', d)
        }
    })
})
