import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { createRequire } from 'module'
import Sequelize from 'sequelize'
import { gen, dbAll, loadModel } from './tools/modelVm.mjs'
import { mk, col, inject } from './tools/injectDesc.mjs'


//rulebook R21: 預設值之判讀.
//  bit(1): b'1'之判讀只用於mysql、mariadb, 其餘方言逐字為資料庫所給之值;
//  date、time、timestamp起首與smalldatetime之型別, 預設值為日期與時間之固定關鍵字(至多一層外括號)者為sequelize.literal;
//  sqlite: 引號(單引號、雙引號、反引號、方括號)寫成者為其內容且一律為文字, localtime與localtimestamp於sqlite不是關鍵字亦為文字
//案名以[對照]起首者為守既有行為之案(修前即為綠)

let dir = path.resolve('./test/_tmp/api-default')

//plain, vm內之物件轉為本context之物件(供deepEqual)
let plain = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)))

//defOf, 以注入之描述產生單表單欄之模型, 回傳該欄之defaultValue
async function defOf(dialect, type, defaultValue) {
    let r = await inject({
        dialect,
        tables: dialect === 'mssql' || dialect === 'mariadb' ? [{ tableName: 't', schema: 's' }] : ['t'],
        desc: { t: mk([['c', col(type, { defaultValue })]]) },
    })
    assert.equal(r.err, null, String(r.err && r.err.message))
    return plain(loadModel(r.text.t).attrs.c.defaultValue)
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

        it('V1 postgres: describeTable所給之值(B\'1\'為1, B\'0\'為0)逐字寫出', async function() {
            assert.equal(await defOf('postgres', 'BIT(1)', '1'), '1')
            assert.equal(await defOf('postgres', 'BIT(1)', '0'), '0')
        })

        it('[對照] V1 mysql、mariadb之b\'1\'為1、b\'0\'為0; mssql之bit以((1))為1', async function() {
            for (let dialect of ['mysql', 'mariadb']) {
                assert.equal(await defOf(dialect, 'BIT(1)', 'b\'1\''), '1', dialect)
                assert.equal(await defOf(dialect, 'BIT(1)', 'b\'0\''), '0', dialect)
            }
            assert.equal(await defOf('mssql', 'BIT', '((1))'), '1')
            assert.equal(await defOf('mssql', 'BIT', '((0))'), '0')
        })
    })

    describe('V2 日期與時間之固定關鍵字', function() {

        it('V2 time類與smalldatetime: 關鍵字為sequelize.literal(原文), 不分大小寫, 至多一層外括號', async function() {
            for (let [dialect, type, d] of [
                ['postgres', 'TIME WITHOUT TIME ZONE', 'CURRENT_TIME'],
                ['postgres', 'TIME WITH TIME ZONE', 'CURRENT_TIME'],
                ['postgres', 'TIME WITHOUT TIME ZONE', 'LOCALTIME'],
                ['mysql', 'TIME', 'current_time'],
                ['mssql', 'SMALLDATETIME', 'CURRENT_TIMESTAMP'],
                ['mssql', 'TIME', '(CURRENT_TIME)'],
                ['mssql', 'DATETIME', '(current_timestamp)'],
            ]) {
                assert.deepEqual(await defOf(dialect, type, d), { literal: d }, `${dialect} ${type} ${d}`)
            }
        })

        it('[對照] V2 date、datetime、timestamp之關鍵字為sequelize.literal; 其他型別為字串', async function() {
            assert.deepEqual(await defOf('mysql', 'DATETIME', 'CURRENT_TIMESTAMP'), { literal: 'CURRENT_TIMESTAMP' })
            assert.deepEqual(await defOf('postgres', 'TIMESTAMP WITH TIME ZONE', 'CURRENT_TIMESTAMP'), { literal: 'CURRENT_TIMESTAMP' })
            assert.deepEqual(await defOf('postgres', 'DATE', 'CURRENT_DATE'), { literal: 'CURRENT_DATE' })
            assert.equal(await defOf('postgres', 'TEXT', 'CURRENT_TIME'), 'CURRENT_TIME')
            assert.equal(await defOf('postgres', 'INTERVAL', 'CURRENT_TIME'), 'CURRENT_TIME')
        })

        it('[對照] V2 其他形狀(兩層括號、轉型、精度、函數之引數、括號不成對)維持字串', async function() {
            for (let d of ['((CURRENT_TIME))', '(now', 'CURRENT_TIME(3)', 'CURRENT_TIME::time', '(CURRENT_TIME', 'CURRENT_TIME)', '10:20:30', '(getdate())']) {
                assert.equal(await defOf('postgres', 'TIME WITHOUT TIME ZONE', d), d, d)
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

        it('[對照] V3 不是單一引號文字者(兩段引號相接、運算式)不還原, 原文為字串', async function() {
            let g = await gen(path.join(dir, 'expr'), ['CREATE TABLE t (id INTEGER PRIMARY KEY, a TEXT DEFAULT (\'a\' || \'b\'), b TEXT DEFAULT ((\'abc\')))'])
            assert.equal(g.state, 'resolved', String(g.rej))
            assert.equal(g.models['t.js'].attrs.a.defaultValue, '\'a\' || \'b\'')
            assert.equal(g.models['t.js'].attrs.b.defaultValue, '(\'abc\')')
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
