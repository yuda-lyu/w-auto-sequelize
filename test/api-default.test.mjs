import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { createRequire } from 'module'
import Sequelize from 'sequelize'
import defaultValue from '../src/default-value.js'
import { gen, dbAll, loadModel } from './tools/modelVm.mjs'
import { mk, col, describedDefault, inject } from './tools/injectDesc.mjs'


//rulebook R21、R22: 預設值之判讀. 判準為[以模型新增一列而不給該欄, 所存之值與資料庫自己之預設值相同].
//  sqlite、postgres、mssql依資料庫所存之原文: 文字與數字為字串, 其餘SQL為sequelize.literal, NULL不寫出, 只能由資料庫填入者不寫出並容許不給值;
//  mysql、mariadb依描述之形狀: bit之b'1'、日期與時間型別之固定關鍵字(至多一層外括號)、識別字加();
//  sqlite: 引號(單引號、雙引號、反引號、方括號)寫成者為其內容且一律為文字, localtime與localtimestamp於sqlite不是關鍵字亦為文字.
//postgres與mssql之原文取自真實伺服器(postgres 17、SQL Server 2022)所給者; mysql與mariadb未以真實伺服器驗證
//案名以[對照]起首者為守既有行為之案(修前即為綠)

let dir = path.resolve('./test/_tmp/api-default')

//plain, vm內之物件轉為本context之物件(供deepEqual)
let plain = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)))

//colOf, 以注入之描述產生單表單欄之模型, 回傳{ attrs: 該欄之屬性, text: 模型檔文字, table: 回傳之tables內該欄 };
//d於postgres、mssql為預設值原文(描述內為sequelize由該原文所得之文字; 以sp_bindefault繫結者原文為null, 描述為其建立語句), 於mysql、mariadb為describeTable所給者
async function colOf(dialect, type, d, ex = {}) {
    let hasRaw = dialect === 'postgres' || dialect === 'mssql'
    let r = await inject({
        dialect,
        tables: dialect === 'mssql' || dialect === 'mariadb' ? [{ tableName: 't', schema: 's' }] : ['t'],
        desc: { t: mk([['c', col(type, { defaultValue: hasRaw ? describedDefault(dialect, d === null ? 'CREATE DEFAULT dft AS N\'x\'' : d) : d, ...ex })]]) },
        raw: hasRaw ? { t: { c: [type.toLowerCase(), d] } } : null,
    })
    assert.equal(r.err, null, String(r.err && r.err.message))
    let m = loadModel(r.text.t)
    assert.ok(m.ok, String(m.err && m.err.message))
    return { attrs: m.attrs.c, text: r.text.t, table: r.tables.t.c }
}

//defOf, 同colOf而只取defaultValue
async function defOf(dialect, type, d) {
    return plain((await colOf(dialect, type, d)).attrs.defaultValue)
}

//sqliteCase, 以decls(各欄之宣告)建立sqlite實檔並產生模型: 回傳{ defs: 模型內各欄之defaultValue, db: 資料庫自己之預設列, model: 以模型寫入之列 }, 兩列之各欄為[型別, 值]
async function sqliteCase(name, decls) {
    let sub = path.join(dir, name)
    let names = decls.map((_, i) => `c${i}`)
    let g = await gen(sub, [`CREATE TABLE t (id INTEGER PRIMARY KEY, ${decls.map((d, i) => `${names[i]} ${d}`).join(', ')})`, 'INSERT INTO t (id) VALUES (1)'])
    assert.equal(g.state, 'resolved', String(g.rej))
    let defs = names.map((n) => plain(g.models['t.js'].attrs[n].defaultValue))

    //以真實之sequelize載入模型檔, 不給任何欄而寫入一列
    let seq = new Sequelize({ dialect: 'sqlite', storage: g.db, logging: false, define: { timestamps: false } })
    try {
        let M = createRequire(import.meta.url)(path.join(g.md, 't.js'))(seq, Sequelize.DataTypes)
        await M.create({ id: 2 })
    }
    finally {
        await seq.close()
    }
    let rows = await dbAll(g.db, `SELECT ${names.map((n) => `typeof(${n}) AS t_${n}, ${n}`).join(', ')} FROM t ORDER BY id`)
    let [a, b] = rows.map((r) => names.map((n) => [r[`t_${n}`], r[n]]))
    return { defs, db: a, model: b }
}


describe('api-default (R21 預設值之判讀)', function() {
    this.timeout(20000)

    before(function() {
        fs.rmSync(dir, { recursive: true, force: true })
    })

    after(function() {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    })

    describe('V1 bit(1)', function() {

        it('V1 sqlite實檔: DEFAULT \'1\'、1、0逐字寫出, 以模型寫入之值與資料庫自己之預設值相同', async function() {
            //DEFAULT b'1'於sqlite為語法錯誤, 無法建表
            let r = await sqliteCase('bit', ['BIT(1) DEFAULT \'1\'', 'bit(1) DEFAULT 1', 'BIT(1) DEFAULT 0', 'BIT(1)'])
            assert.deepEqual(r.defs, ['1', '1', '0', undefined])
            assert.deepEqual(r.db, [['integer', 1], ['integer', 1], ['integer', 0], ['null', null]])
            assert.deepEqual(r.model, r.db)
        })

        it('V1 postgres: B\'1\'為1, B\'0\'為0', async function() {
            assert.equal(await defOf('postgres', 'BIT(1)', '\'1\'::"bit"'), '1')
            assert.equal(await defOf('postgres', 'BIT(1)', '\'0\'::"bit"'), '0')
        })

        it('V1 mssql之bit: 數字0為0, 其餘數字(如2)為1; 文字原樣(伺服器收\'1\'與\'true\'); NULL不寫出', async function() {
            for (let [d, exp] of [['((1))', '1'], ['((0))', '0'], ['((2))', '1'], ['(\'1\')', '1'], ['(\'true\')', 'true'], ['(NULL)', undefined]]) {
                assert.equal(await defOf('mssql', 'BIT', d), exp, d)
            }
        })

        it('[對照] V1 mysql、mariadb之b\'1\'為1、b\'0\'為0', async function() {
            for (let dialect of ['mysql', 'mariadb']) {
                assert.equal(await defOf(dialect, 'BIT(1)', 'b\'1\''), '1', dialect)
                assert.equal(await defOf(dialect, 'BIT(1)', 'b\'0\''), '0', dialect)
            }
        })

        it('V1 mysql、mariadb之bit(n)(n大於1): b\'101\'為sequelize.literal; 其他形狀(含未閉合、非0與1)與其他型別為字串', async function() {
            for (let dialect of ['mysql', 'mariadb']) {
                assert.deepEqual(await defOf(dialect, 'BIT(3)', 'b\'101\''), { literal: 'b\'101\'' }, dialect)
                for (let d of ['b\'102\'', 'b\'101', 'b\'1\'x']) {
                    assert.equal(await defOf(dialect, 'BIT(3)', d), d, `${dialect} ${d}`)
                }
                assert.equal(await defOf(dialect, 'VARCHAR(9)', 'b\'101\''), 'b\'101\'', dialect)
            }
        })
    })

    describe('V2 日期與時間之固定關鍵字', function() {

        it('V2 time類與smalldatetime: 關鍵字為sequelize.literal, 不分大小寫; mssql之外括號去除', async function() {
            for (let [dialect, type, d, exp = d] of [
                ['postgres', 'TIME WITHOUT TIME ZONE', 'CURRENT_TIME'],
                ['postgres', 'TIME WITH TIME ZONE', 'CURRENT_TIME'],
                ['postgres', 'TIME WITHOUT TIME ZONE', 'LOCALTIME'],
                ['mysql', 'TIME', 'current_time'],
                ['mysql', 'TIME', '(current_time)'],
                ['mssql', 'SMALLDATETIME', '(getdate())', 'getdate()'],
                ['mssql', 'DATETIME', '(getdate())', 'getdate()'],
            ]) {
                assert.deepEqual(await defOf(dialect, type, d), { literal: exp }, `${dialect} ${type} ${d}`)
            }
        })

        it('[對照] V2 date、datetime、timestamp之關鍵字為sequelize.literal; mysql之其他型別為字串', async function() {
            assert.deepEqual(await defOf('mysql', 'DATETIME', 'CURRENT_TIMESTAMP'), { literal: 'CURRENT_TIMESTAMP' })
            assert.deepEqual(await defOf('postgres', 'TIMESTAMP WITH TIME ZONE', 'CURRENT_TIMESTAMP'), { literal: 'CURRENT_TIMESTAMP' })
            assert.deepEqual(await defOf('postgres', 'DATE', 'CURRENT_DATE'), { literal: 'CURRENT_DATE' })
            assert.equal(await defOf('mysql', 'TEXT', 'CURRENT_TIME'), 'CURRENT_TIME')
        })

        it('[對照] V2 mysql之其他形狀(兩層括號、轉型、精度、括號不成對)維持字串', async function() {
            for (let d of ['((CURRENT_TIME))', '(now', 'CURRENT_TIME(3)', 'CURRENT_TIME::time', '(CURRENT_TIME', 'CURRENT_TIME)', '10:20:30', '(getdate())']) {
                assert.equal(await defOf('mysql', 'TIME', d), d, d)
            }
        })

        it('V2 sqlite實檔: 關鍵字為literal(模型可寫入, 值之形狀與資料庫自己之預設值相同); 引號寫成者與localtime、localtimestamp為文字', async function() {
            let r = await sqliteCase('time', [
                'TIME DEFAULT CURRENT_TIME',
                'TIME DEFAULT (CURRENT_TIME)',
                'TIME DEFAULT ((CURRENT_TIME))',
                'SMALLDATETIME DEFAULT CURRENT_TIMESTAMP',
                'DATETIME DEFAULT CURRENT_TIMESTAMP',
                'TIME DEFAULT \'CURRENT_TIME\'',
                'TIME DEFAULT "current_time"',
                'TIME DEFAULT LOCALTIME',
                'TIME DEFAULT localtimestamp',
            ])
            assert.deepEqual(r.defs, [
                { literal: 'CURRENT_TIME' },
                { literal: 'CURRENT_TIME' },
                { literal: '(CURRENT_TIME)' },
                { literal: 'CURRENT_TIMESTAMP' },
                { literal: 'CURRENT_TIMESTAMP' },
                'CURRENT_TIME',
                'current_time',
                'LOCALTIME',
                'localtimestamp',
            ])
            //值隨執行時刻變動者以形狀比對, 其餘逐字
            let shape = (vs) => vs.map(([t, v]) => [t, String(v).replace(/\d/g, '9')])
            assert.deepEqual(shape(r.model), shape(r.db))
            assert.deepEqual(r.model.slice(5), r.db.slice(5))
        })
    })

    describe('V3 sqlite以引號寫成之預設值', function() {

        it('V3 單引號、雙引號、反引號、方括號: 模型之預設值為其內容且為字串(形狀為函數呼叫或關鍵字者亦同), 以模型寫入之值與資料庫自己之預設值相同', async function() {
            let decls = [
                ['TEXT DEFAULT "abc"', 'abc'],
                ['TEXT DEFAULT "a""b"', 'a"b'],
                ['TEXT DEFAULT "it\'s"', 'it\'s'],
                ['TEXT DEFAULT ""', ''],
                ['TEXT DEFAULT "x()"', 'x()'],
                ['TEXT DEFAULT `abc`', 'abc'],
                ['TEXT DEFAULT `a``b`', 'a`b'],
                ['TEXT DEFAULT [abc]', 'abc'],
                ['TEXT DEFAULT [x()]', 'x()'],
                ['TEXT DEFAULT \'x()\'', 'x()'],
                ['TEXT DEFAULT \'it\'\'s\'', 'it\'s'],
                ['TEXT DEFAULT \'"abc"\'', '"abc"'],
                ['TEXT DEFAULT abc', 'abc'],
            ]
            let r = await sqliteCase('quoted', decls.map(([d]) => d))
            assert.deepEqual(r.defs, decls.map(([, e]) => e))
            assert.deepEqual(r.db, decls.map(([, e]) => ['text', e]))
            assert.deepEqual(r.model, r.db)
        })

        it('V3 不是單一引號文字者(兩段引號相接、運算式)為sequelize.literal, 以括號包住; 所存之值與資料庫自己之預設值相同', async function() {
            let r = await sqliteCase('expr', ['TEXT DEFAULT (\'a\' || \'b\')', 'TEXT DEFAULT ((\'abc\'))'])
            assert.deepEqual(r.defs, [{ literal: '(\'a\' || \'b\')' }, { literal: '(\'abc\')' }])
            assert.deepEqual(r.db, [['text', 'ab'], ['text', 'abc']])
            assert.deepEqual(r.model, r.db)
        })
    })

    describe('V5 sqlite日期與時間以外之欄', function() {

        it('V5 關鍵字、TRUE、FALSE、運算式、位元組與十六進位字面值: 為sequelize.literal, 所存之型別與值與資料庫自己之預設值相同', async function() {
            let decls = [
                ['INTEGER DEFAULT TRUE', { literal: 'TRUE' }],
                ['TEXT DEFAULT false', { literal: 'false' }],
                ['INTEGER DEFAULT (1+2)', { literal: '(1+2)' }],
                ['TEXT DEFAULT ((1)+(2))', { literal: '((1)+(2))' }],
                ['BLOB DEFAULT x\'4142\'', { literal: 'x\'4142\'' }],
                ['TEXT DEFAULT X\'41\'', { literal: 'X\'41\'' }],
                ['INTEGER DEFAULT 0x10', { literal: '0x10' }],
                ['TEXT DEFAULT (upper(\'a(b\'))', { literal: '(upper(\'a(b\'))' }],
                ['TEXT DEFAULT (abs(-1))', { literal: '(abs(-1))' }],
                ['REAL DEFAULT (1 --\n)', { literal: '(1 --\n)' }],
                ['INTEGER DEFAULT (--a\n1+2 --b\n)', { literal: '(--a\n1+2 --b\n)' }],
                ['VARCHAR(20) DEFAULT (\'x\' || \'()\')', { literal: '(\'x\' || \'()\')' }],
            ]
            let r = await sqliteCase('sql', decls.map(([d]) => d))
            assert.deepEqual(r.model, r.db)
            assert.deepEqual(r.defs.map((d) => (d.literal === undefined ? d : { literal: d.literal.replace(/ +(?=\n)/, ' ') })), decls.map(([, e]) => e))
        })

        it('V5 CURRENT_TIMESTAMP、CURRENT_DATE、CURRENT_TIME於文字欄: 為sequelize.literal, 所存者為時刻之文字而非關鍵字', async function() {
            let kws = ['CURRENT_TIMESTAMP', 'CURRENT_DATE', 'current_time']
            let r = await sqliteCase('kw', kws.map((k) => `TEXT DEFAULT ${k}`))
            assert.deepEqual(r.defs, kws.map((literal) => ({ literal })))
            let shape = (vs) => vs.map(([t, v]) => [t, String(v).replace(/\d/g, '9')])
            assert.deepEqual(shape(r.db), [['text', '9999-99-99 99:99:99'], ['text', '9999-99-99'], ['text', '99:99:99']])
            assert.deepEqual(shape(r.model), shape(r.db))
        })

        it('V5 寫成字串即會存成他值之文字與數字: 為sequelize.literal(文字欄之1.50與+3、BLOB欄之數字、日期欄之文字與數字、JSON欄與浮點數欄之文字), 其餘維持字串', async function() {
            let decls = [
                ['TEXT DEFAULT 1.50', { literal: '1.50' }],
                ['TEXT DEFAULT +3', { literal: '+3' }],
                ['TEXT DEFAULT 1e3', { literal: '1e3' }],
                ['TEXT DEFAULT 007', { literal: '007' }],
                ['TEXT DEFAULT -0', { literal: '-0' }],
                ['BLOB DEFAULT 5', { literal: '5' }],
                ['DATETIME DEFAULT \'2020-01-02 03:04:05\'', { literal: '\'2020-01-02 03:04:05\'' }],
                ['TIMESTAMP DEFAULT 5', { literal: '5' }],
                ['DATE DEFAULT \'it\'\'s\'', { literal: '\'it\'\'s\'' }],
                ['JSON DEFAULT \'{"a":1}\'', { literal: '\'{"a":1}\'' }],
                ['REAL DEFAULT abc', { literal: '\'abc\'' }],
                ['DOUBLE PRECISION DEFAULT \'x\'', { literal: '\'x\'' }],
                ['TEXT DEFAULT 5', '5'],
                ['TEXT DEFAULT -1.5', '-1.5'],
                //有效數字15位以內者之寫法不變, 超過者sqlite轉為文字時可能捨入
                ['TEXT DEFAULT 1234567890123.45', '1234567890123.45'],
                ['TEXT DEFAULT 12345678901234.56', { literal: '12345678901234.56' }],
                ['DATE DEFAULT \'2020-01-02\'', '2020-01-02'],
                ['REAL DEFAULT \'1.5\'', '1.5'],
                ['INTEGER DEFAULT 007', '007'],
                ['DECIMAL(10,2) DEFAULT 1.50', '1.50'],
                ['BLOB DEFAULT \'ab\'', 'ab'],
            ]
            let r = await sqliteCase('keep', decls.map(([d]) => d))
            assert.deepEqual(r.model, r.db)
            assert.deepEqual(r.defs, decls.map(([, e]) => e))
        })

        it('V5 DEFAULT NULL不分大小寫皆不寫出; TINYINT(1)之0與1為布林, 其餘依原文', async function() {
            let r = await sqliteCase('null', ['TEXT DEFAULT null', 'TEXT DEFAULT (NULL)', 'TINYINT(1) DEFAULT 1', 'TINYINT(1) DEFAULT 0', 'TINYINT(1) DEFAULT 5', 'TINYINT(1) DEFAULT \'abc\'', 'TINYINT(1) DEFAULT TRUE'])
            assert.deepEqual(r.defs, [undefined, undefined, true, false, '5', 'abc', { literal: 'TRUE' }])
            assert.deepEqual(r.model, r.db)
        })

        it('V5 含$名稱之SQL(sequelize會當成綁定參數): 不寫出預設值而加註解, 不可空之欄亦可不給值而由資料庫填入; 以字串寫出之文字不受影響', async function() {
            let decls = ['TEXT NOT NULL DEFAULT (\'$5\' || \'x\')', 'TEXT DEFAULT (\'a $$\' || \'b\')', 'TEXT DEFAULT \'$5 $$\'', 'TEXT DEFAULT (\'US$5\' || \'\')']
            let r = await sqliteCase('bind', decls)
            assert.deepEqual(r.defs, [undefined, undefined, '$5 $$', { literal: '(\'US$5\' || \'\')' }])
            assert.deepEqual(r.db, [['text', '$5x'], ['text', 'a $$b'], ['text', '$5 $$'], ['text', 'US$5']])
            assert.deepEqual(r.model, r.db)
            let code = fs.readFileSync(path.join(dir, 'bind', 'models', 't.js'), 'utf8')
            assert.equal(code.split('// default value: the database fills it in when no value is given\n').length - 1, 2)
        })
    })

    describe('V6 mssql之預設值原文', function() {

        it('V6 文字與數字: 去除成對之外括號, 為字串(N前綴非內容, 單引號以兩個表示; 文字內之括號、引號、N與函數之形狀皆為內容)', async function() {
            for (let [type, d, exp] of [
                ['INT', '((0))', '0'], ['INT', '((-1))', '-1'], ['INT', '(\'5\')', '5'], ['SMALLINT', '((7))', '7'],
                ['DECIMAL(10,2)', '((1.50))', '1.50'], ['DECIMAL(10,2)', '((-1.5))', '-1.5'], ['FLOAT', '((1.5))', '1.5'], ['REAL', '((0.5))', '0.5'],
                ['NVARCHAR(50)', '(N\'文字\')', '文字'], ['NVARCHAR(50)', '(\'abc\')', 'abc'], ['NVARCHAR(50)', '(\'it\'\'s\')', 'it\'s'], ['NVARCHAR(50)', '(\'\')', ''], ['NVARCHAR(50)', '(\'\'\'\')', '\''],
                ['NVARCHAR(50)', '(\'a)b(\')', 'a)b('], ['NVARCHAR(50)', '(\'(abc)\')', '(abc)'], ['NVARCHAR(50)', '(\'N\'\'x\'\'\')', 'N\'x\''], ['NVARCHAR(50)', '(\'[a]"b"\')', '[a]"b"'], ['NVARCHAR(50)', '(\'a\\b\')', 'a\\b'],
                ['NVARCHAR(50)', '(\'getdate()\')', 'getdate()'], ['NVARCHAR(50)', '(N\'x()\')', 'x()'], ['NVARCHAR(50)', '(\'$5 $$\')', '$5 $$'], ['NVARCHAR(50)', '((5))', '5'], ['NVARCHAR(50)', '((5.10))', '5.10'], ['NVARCHAR(MAX)', '(N\'甲\')', '甲'],
                ['DATE', '(\'2020-01-02\')', '2020-01-02'], ['TIME', '(\'10:20:30\')', '10:20:30'], ['UNIQUEIDENTIFIER', '(\'11111111-2222-3333-4444-555555555555\')', '11111111-2222-3333-4444-555555555555'],
            ]) {
                assert.equal(await defOf('mssql', type, d), exp, `${type} ${d}`)
            }
        })

        it('V6 函數與運算式: 為sequelize.literal, 只去除包住整段之外括號', async function() {
            for (let [type, d, exp] of [
                ['DATETIME', '(getdate())', 'getdate()'], ['DATETIME2', '(sysdatetime())', 'sysdatetime()'], ['DATE', '(getdate())', 'getdate()'], ['NVARCHAR(50)', '(getdate())', 'getdate()'],
                ['INT', '((1)+(2))', '(1)+(2)'], ['INT', '(len(\'a(b\'))', 'len(\'a(b\')'], ['INT', '(NEXT VALUE FOR [sq1])', 'NEXT VALUE FOR [sq1]'], ['NVARCHAR(50)', '(\'(\'+\')\')', '\'(\'+\')\''], ['NVARCHAR(50)', '([dbo].[f)(]())', '[dbo].[f)(]()'],
                ['NVARCHAR(50)', '(CONVERT([varchar](8),getdate(),(112)))', 'CONVERT([varchar](8),getdate(),(112))'], ['UNIQUEIDENTIFIER', '(newid())', 'newid()'],
            ]) {
                assert.deepEqual(await defOf('mssql', type, d), { literal: exp }, `${type} ${d}`)
            }
        })

        it('V6 寫成字串即會被拒收或存成他值者: 為sequelize.literal(整數欄之小數、含指數者、money、二進位、sql_variant、日期時間欄之文字)', async function() {
            for (let [type, d, exp] of [
                ['INT', '((1.7))', '1.7'], ['BIGINT', '((9007199254740993.))', '9007199254740993.'], ['DECIMAL(8,3)', '((1.0000000000000000e+002))', '1.0000000000000000e+002'], ['FLOAT', '((1.0000000000000000e+010))', '1.0000000000000000e+010'],
                ['MONEY', '((5))', '5'], ['MONEY', '(\'5\')', '\'5\''], ['SMALLMONEY', '((5.5))', '5.5'], ['VARBINARY(10)', '(0x4142)', '0x4142'], ['VARBINARY(10)', '((5))', '5'], ['IMAGE', '(\'a\')', '\'a\''], ['SQL_VARIANT', '((5))', '5'],
                ['DATETIME', '(\'2020-01-02\')', '\'2020-01-02\''], ['DATETIME', '((0))', '0'], ['DATETIMEOFFSET', '(\'2020-01-02 03:04:05 +08:00\')', '\'2020-01-02 03:04:05 +08:00\''], ['DATE', '(\'20200102\')', '\'20200102\''],
            ]) {
                assert.deepEqual(await defOf('mssql', type, d), { literal: exp }, `${type} ${d}`)
            }
        })

        it('V6 NULL不寫出且沒有註解; 只能由資料庫填入者(newsequentialid()、以sp_bindefault繫結而沒有原文者、$起首之money字面值)不寫出而加註解, 不可空者寫成allowNull: true, 回傳之tables維持不可空', async function() {
            let n = await colOf('mssql', 'INT', '(NULL)', { allowNull: false })
            assert.ok(!('defaultValue' in n.attrs))
            assert.ok(!n.text.includes('//'))
            assert.equal(n.attrs.allowNull, false)
            assert.equal(n.table.defaultValue, null)
            for (let [type, d] of [['UNIQUEIDENTIFIER', '(newsequentialid())'], ['UNIQUEIDENTIFIER', '(NEWSEQUENTIALID ( ))'], ['NVARCHAR(9)', null], ['MONEY', '(($5.2500))']]) {
                let r = await colOf('mssql', type, d, { allowNull: false })
                assert.ok(!('defaultValue' in r.attrs), `${type} ${d}`)
                assert.ok(r.text.includes('\t\t\t// default value: the database fills it in when no value is given\n'), r.text)
                assert.equal(r.attrs.allowNull, true)
                assert.equal(r.table.allowNull, false)
                assert.equal(r.table.defaultValue, d)
            }
        })

        it('V6 回傳之tables: 文字為其內容, 其餘為原文', async function() {
            for (let [d, exp] of [['(N\'it\'\'s\')', 'it\'s'], ['((5))', '((5))'], ['(getdate())', '(getdate())']]) {
                assert.equal((await colOf('mssql', 'NVARCHAR(50)', d)).table.defaultValue, exp, d)
            }
        })
    })

    describe('V7 postgres之預設值原文', function() {

        it('V7 文字(可帶轉型)與數字為字串: 內含之單引號、::、函數與關鍵字之形狀皆為內容', async function() {
            for (let [type, d, exp] of [
                ['TEXT', '\'abc\'::text', 'abc'], ['TEXT', '\'it\'\'s\'::text', 'it\'s'], ['TEXT', '\'a::b\'::text', 'a::b'], ['TEXT', '\'now()\'::text', 'now()'], ['TEXT', '\'\'::text', ''], ['TEXT', '\'x\'', 'x'],
                ['CHARACTER VARYING(9)', '\'a\'::character varying(9)', 'a'], ['mood', '\'ok\'::"My Mood"', 'ok'], ['mood', '\'ok\'::other."a""b"', 'ok'], ['INTEGER', '\'-1\'::integer', '-1'], ['INTEGER', '5', '5'], ['NUMERIC(10,2)', '1.50', '1.50'], ['BYTEA', '\'\\x4142\'::bytea', '\\x4142'],
                ['DATE', '\'2020-01-02\'::date', '2020-01-02'], ['TIME WITHOUT TIME ZONE', '\'10:20:00\'::time without time zone', '10:20:00'], ['BIT(4)', '\'1010\'::"bit"', '1010'],
            ]) {
                assert.equal(await defOf('postgres', type, d), exp, `${type} ${d}`)
            }
        })

        it('V7 函數、關鍵字、運算式為sequelize.literal, 識別字加()為sequelize.fn, NULL不寫出', async function() {
            for (let [type, d, exp] of [
                ['TEXT', 'upper(\'x\'::text)', { literal: 'upper(\'x\'::text)' }], ['TEXT', '(\'a\'::text || \'b\'::text)', { literal: '(\'a\'::text || \'b\'::text)' }], ['TEXT', 'CURRENT_USER', { literal: 'CURRENT_USER' }], ['INTEGER', '(1 + 2)', { literal: '(1 + 2)' }],
                ['TIMESTAMP WITH TIME ZONE', '(now() - \'100 years\'::interval)', { literal: '(now() - \'100 years\'::interval)' }], ['TIMESTAMP WITH TIME ZONE', 'now()', { fn: 'now' }], ['UUID', 'gen_random_uuid()', { fn: 'gen_random_uuid' }], ['INTEGER', 'nextval(\'s_seq\'::regclass)', { literal: 'nextval(\'s_seq\'::regclass)' }],
                ['TEXT', 'NULL::text', undefined], ['TEXT', 'NULL::character varying', undefined],
            ]) {
                assert.deepEqual(await defOf('postgres', type, d), exp, `${type} ${d}`)
            }
        })

        it('V7 寫成字串即會存成他值者: 日期時間、JSON、陣列欄之文字為sequelize.literal(含轉型之原文)', async function() {
            for (let [type, d] of [
                ['TIMESTAMP WITHOUT TIME ZONE', '\'2020-01-02 03:04:05\'::timestamp without time zone'], ['JSONB', '\'{"a": 1}\'::jsonb'], ['JSON', '\'[]\'::json'],
            ]) {
                assert.deepEqual(await defOf('postgres', type, d), { literal: d }, `${type} ${d}`)
            }
        })

        it('V7 整數欄之預設值不是整數者(資料庫存入時捨入, 而不收含小數點之字串): 為sequelize.literal; 整數與其他數值型別維持字串', async function() {
            for (let type of ['SMALLINT', 'INTEGER', 'BIGINT']) {
                assert.deepEqual(await defOf('postgres', type, '1.5'), { literal: '1.5' }, type)
                assert.deepEqual(await defOf('postgres', type, '\'-1.5\'::numeric'), { literal: '\'-1.5\'::numeric' }, type)
                assert.equal(await defOf('postgres', type, '12'), '12', type)
                assert.equal(await defOf('postgres', type, '\'-12\'::integer'), '-12', type)
            }
            for (let type of ['NUMERIC(10,2)', 'REAL', 'DOUBLE PRECISION', 'TEXT']) {
                assert.equal(await defOf('postgres', type, '1.5'), '1.5', type)
            }
        })

        it('[對照] V7 描述已給布林者(true、false)維持布林, 不查原文', async function() {
            let r = await inject({ dialect: 'postgres', tables: ['t'], desc: { t: mk([['c', col('BOOLEAN', { defaultValue: true })]]) }, raw: {} })
            assert.equal(loadModel(r.text.t).attrs.c.defaultValue, true)
            assert.ok(!r.sqls.some((q) => q.includes(' AS column_default ')))
        })

        it('V7 沒有預設值亦沒有陣列與自訂型別之表: 不另查原文', async function() {
            for (let dialect of ['postgres', 'mssql']) {
                let r = await inject({ dialect, tables: [dialect === 'mssql' ? { tableName: 't', schema: 's' } : 't'], desc: { t: mk([['c', col('INTEGER')]]) }, raw: {} })
                assert.equal(r.err, null)
                assert.equal(r.sqls.length, 1, r.sqls.join('\n'))
            }
        })
    })

    describe('V8 原文之判讀函數', function() {
        let { readSqlite, readMssql, readPostgres, isWrapped } = defaultValue

        it('V8 判讀結果為{ kind, val, sql }: 文字之val為其內容, 數字為其文字, 其餘SQL只有sql, NULL與只能由資料庫填入者只有kind', function() {
            for (let [fn, raw, exp] of [
                [readSqlite, '5', { kind: 'num', val: '5', sql: '5' }],
                [readSqlite, '\'a\'\'b\'', { kind: 'text', val: 'a\'b', sql: '\'a\'\'b\'' }],
                [readSqlite, '"it\'s"', { kind: 'text', val: 'it\'s', sql: '\'it\'\'s\'' }],
                [readSqlite, '1+2', { kind: 'sql', sql: '(1+2)' }],
                [readSqlite, 'NULL', { kind: 'null' }],
                [readMssql, '((5))', { kind: 'num', val: '5', sql: '5' }],
                [readMssql, '(N\'a\'\'b\')', { kind: 'text', val: 'a\'b', sql: 'N\'a\'\'b\'' }],
                [readMssql, '(getdate())', { kind: 'sql', sql: 'getdate()' }],
                [readMssql, '(NULL)', { kind: 'null' }],
                [readMssql, '(newsequentialid())', { kind: 'auto' }],
                [readMssql, null, { kind: 'auto' }],
                [readPostgres, '5', { kind: 'num', val: '5', sql: '5' }],
                [readPostgres, '\'a\'\'b\'::text', { kind: 'text', val: 'a\'b', sql: '\'a\'\'b\'::text' }],
                [readPostgres, 'now()', { kind: 'sql', sql: 'now()' }],
                [readPostgres, 'NULL::text', { kind: 'null' }],
            ]) {
                assert.deepEqual(fn(raw), exp, String(raw))
            }
        })

        it('V8 isWrapped: 整段為一對相配之外括號所包住者才成立; 引號與方括號內之括號不計, 括號或引號不成對者不成立', function() {
            for (let s of ['(a)', '((a)+(b))', '(\'(\')', '("(")', '(`(`)', '([(])', '(\')\'+")"+`)`+[)])']) {
                assert.equal(isWrapped(s), true, s)
            }
            for (let s of ['', 'a', '(a', 'a)', '(a)+(b)', '((a)', '(\'a)', '("a)']) {
                assert.equal(isWrapped(s), false, s)
            }
        })
    })

    describe('V4 欄數多之表', function() {

        it('V4 產生模型文字時, 去除空白與逗號所處理之字元總數與輸出長度成正比(不對已產生之全部文字逐欄重做)', async function() {
            let n = 600
            let desc = { t: mk(Array.from({ length: n }, (_, i) => [`c${i}`, col('INTEGER')])) }
            let total = 0
            let names = ['trim', 'trimEnd', 'trimRight', 'replace']
            let olds = names.map((k) => String.prototype[k])
            names.forEach((k, i) => {
                // eslint-disable-next-line no-extend-native
                String.prototype[k] = function(...a) {
                    total += this.length
                    return olds[i].apply(this, a)
                }
            })
            let r
            try {
                r = await inject({ dialect: 'postgres', tables: ['t'], desc })
            }
            finally {
                names.forEach((k, i) => {
                    // eslint-disable-next-line no-extend-native
                    String.prototype[k] = olds[i]
                })
            }
            assert.equal(r.err, null)
            assert.equal(loadModel(r.text.t).keys.length, n)
            assert.ok(total > r.text.t.length, `計數未生效: ${total}`)
            assert.ok(total < r.text.t.length * 20, `處理之字元總數${total}, 輸出長度${r.text.t.length}`)
        })
    })
})
